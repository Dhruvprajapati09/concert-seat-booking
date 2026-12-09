# Concert Seat Booking (MERN)

Hold seats, pay for them, let holds expire on their own, and never sell a seat twice, even when
hundreds of thousands of people hit "book" in the same minute.

**Stack:** MongoDB + Express + React (Vite) + Node.js. No Redis, no queue, no transactions: the whole
correctness story rests on one MongoDB guarantee (single-document updates are atomic), which also
means it runs on a plain standalone MongoDB.

---

## Design note: 50,000 seats, 500,000 people, first ten minutes

1. **A seat can only be won once, because the database decides, not the server.** Every seat is one
   document. Holding a seat is a single conditional update ("set to held *only if* it is available or
   its hold has expired"). MongoDB applies single-document updates atomically, so when 300 people
   click the same seat, exactly one update matches. No in-memory locks, so the API is stateless and
   we can run as many servers as we need.
2. **Holds expire on their own, with no timers to lose.** Each held seat stores `holdExpiresAt`. A hold
   whose time has passed is treated as free by every read and every write, so expiry is correct even if
   a server restarts or the cleanup job is down. A small sweeper job only tidies the data and keeps
   the counts exact. It is idempotent, so running it on every server is safe.
3. **Several seats are all-or-nothing.** One `updateMany` grabs the seats; if we did not get all of
   them we give back only the ones carrying *our* hold id and report which seats were taken. Nobody
   ends up with half a group. Anti-hoarding: max 6 seats per hold, and one active hold per person
   (a new hold releases the old one).
4. **Paying is safe to retry and cannot lose the seats mid-payment.** Paying first locks the hold
   (`active -> paying`, only if it has not expired, only one request can win), gives the seats a short
   grace period, charges the card with the hold id as the idempotency key, then flips every seat to
   `sold` atomically and creates the booking. A unique index on the booking's hold makes a double
   click return the same booking. If the card is declined the person keeps their remaining time. If
   (very rarely) seats are lost during a slow payment, the charge is refunded.
5. **The read path, not the write path, is where 500,000 people hurt.** Most traffic is people
   refreshing the seat map, so reads never touch the hot path of writes: the UI is a two-step drill
   down (50 section tiles, then the ~1,000 seats of one section, not 50,000 at once), each server
   answers from a 1.5 s in-memory cache with request coalescing (one DB query per key per window no
   matter how many callers), and clients poll with jitter and pause when the tab is hidden. A stale
   map is harmless: the write is the source of truth and the person simply gets a clear "just taken"
   message and the seat is removed from their selection.
6. **What I would add for the real on-sale (not built here):** a virtual waiting room that admits
   people in small batches (for example 2-5k at a time, the rest see a queue position), per-user auth
   instead of an anonymous session id, Redis for shared counters and rate limiting across servers,
   Server-Sent Events plus a CDN for the seat map, a MongoDB replica set with `show` as the shard key,
   a real payment gateway with webhooks, and a reconciliation job for the tiny crash window between
   "seats sold" and "booking written".

Rough numbers: 500,000 people over ten minutes is about 830 arrivals per second on average, with a spike
at the start. Hold and pay requests are a small fraction of that, and each is a handful of indexed
single-document updates, so writes are cheap. Reads are made cheap by caching.

---

## Run it

Requirements: Node 18+, MongoDB (local install, or `docker compose up -d` using the included file).

```bash
npm run install:all          # root + server + client
cp server/.env.example server/.env
npm run seed                 # creates one show with 50,000 seats (50 sections x 20 rows x 50 seats)
npm run dev                  # API on :5000, web app on :5173
```

Open http://localhost:5173. To see expiry quickly, set `HOLD_SECONDS=30` in `server/.env`.

Demo payment: any card number works; a number ending in `0000` is declined.

### Prove the concurrency guarantees

```bash
# terminal 1 (rate limit off because every request comes from one IP; short hold to test expiry)
cd server && RATE_LIMIT=off HOLD_SECONDS=6 npm run dev
# terminal 2
npm run loadtest
```

| Test | What it checks |
| --- | --- |
| 1 | 300 people hold the same 4 seats at once: at most one wins and no seat leaks afterwards |
| 2 | 1,500 people grab 2 random seats of one 1,000-seat section and pay: no seat is in two bookings, sold seats in the DB equal seats in bookings, nothing stuck in `held` |
| 3 | a hold expires by itself and another person can then take the seat |

---

## API

All requests send an `x-session-id` header (the browser generates one). Holds and bookings are only
visible to the session that created them.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/shows` | list shows |
| GET | `/api/shows/:showId/sections` | per-section price and free / held / sold counts (cached) |
| GET | `/api/shows/:showId/sections/:section/seats` | seats of one section with status (cached) |
| POST | `/api/holds` | `{ showId, seatIds[] }` hold seats. `201` hold, `409` with `unavailableSeatIds` |
| GET | `/api/holds/:id` | hold status, seats, `expiresAt` and `serverNow` (for a correct countdown) |
| POST | `/api/holds/:id/pay` | `{ paymentToken }`. `201` booking, `402` declined, `410` expired, `409` already paying |
| DELETE | `/api/holds/:id` | give the seats back |
| GET | `/api/bookings/:id` | a booking |

## Project layout

```
server/src
  models/      Seat, Hold, Booking, Show (indexes documented in the files)
  services/    seatService.js (all booking rules), cache.js, payment.js (mock gateway)
  routes/      thin HTTP layer + rate limits
  jobs/        sweeper.js (expired-hold cleanup)
  scripts/     seed.js, loadtest.js
client/src
  components/  SectionPicker, SeatMap, Checkout, Confirmation
  api.js, hooks.js (polling with jitter, server-clock countdown)
```

## Trade-offs I made on purpose

- **Overlapping group grabs can back off together.** If two people request overlapping seat sets at the
  same instant, both may fail rather than risk a deadlock. Nobody gets a wrong seat and no seat is leaked;
  they get a clear message and retry. This is better than locks for a hot on-sale.
- **Seat counts are computed by aggregation and cached for 1.5 s**, simple and exact enough for 50k
  seats. At larger scale I would keep per-section counters.
- **Payment is mocked** behind one function so a real gateway slots in without touching the booking rules.
- **Anonymous sessions** keep the demo focused on the booking problem. Real accounts would replace
  `x-session-id`.
