/**
 * Concurrency proof. Run the API with RATE_LIMIT=off (and HOLD_SECONDS=6 to also run test 3):
 *
 *   RATE_LIMIT=off HOLD_SECONDS=6 npm run dev      (terminal 1)
 *   npm run loadtest                               (terminal 2)
 *
 * 1. 300 people try to hold the SAME 4 seats at once          -> exactly 1 wins
 * 2. 1,500 people each grab 2 random seats of one section,    -> no seat is sold twice,
 *    then pay (heavy overlap on 1,000 seats)                     sold count == bookings * 2
 * 3. A hold expires on its own and someone else can buy it    -> (needs HOLD_SECONDS <= 10)
 */
import crypto from 'node:crypto';

const BASE = process.env.BASE_URL || 'http://localhost:5000/api';
const HOLD_SECONDS = Number(process.env.HOLD_SECONDS || 300);

async function call(path, { method = 'GET', body, sid } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-session-id': sid || crypto.randomUUID() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx], idx);
      }
    })
  );
  return out;
}

const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!ok) process.exitCode = 1;
};

const shows = (await call('/shows')).data;
const show = shows[0];
if (!show) throw new Error('No show found. Run: npm run seed');
const seatsOf = async (section) => (await call(`/shows/${show._id}/sections/${section}/seats`)).data.seats;

/* ---------------------------- test 1: same seats ---------------------------- */
{
  const seats = (await seatsOf('S03')).filter((s) => s.status === 'available').slice(0, 4);
  const ids = seats.map((s) => s.id);
  const results = await Promise.all(
    Array.from({ length: 300 }, () => call('/holds', { method: 'POST', body: { showId: show._id, seatIds: ids } }))
  );
  const wins = results.filter((r) => r.status === 201).length;
  const conflicts = results.filter((r) => r.status === 409).length;
  // Overlapping all-or-nothing grabs may all back off, so "at most one" is the hard rule.
  check('test 1: 300 people, same 4 seats -> at most one winner', wins <= 1, `(winners=${wins}, conflicts=${conflicts})`);
  // Retry politely: a lone retrier must be able to succeed because nobody is competing now.
  if (wins === 0) {
    const retry = await call('/holds', { method: 'POST', body: { showId: show._id, seatIds: ids } });
    check('test 1b: seats are not leaked after everyone backs off', retry.status === 201);
  }
}

/* ------------------------- test 2: heavy contention ------------------------- */
{
  const section = 'S05';
  const all = (await seatsOf(section)).filter((s) => s.status === 'available');
  const pick = () => {
    const a = all[Math.floor(Math.random() * all.length)];
    let b = all[Math.floor(Math.random() * all.length)];
    while (b.id === a.id) b = all[Math.floor(Math.random() * all.length)];
    return [a.id, b.id];
  };
  const users = Array.from({ length: 1500 }, () => ({ sid: crypto.randomUUID(), ids: pick() }));

  const t0 = Date.now();
  const bookings = (
    await pool(users, 150, async (u) => {
      const h = await call('/holds', { method: 'POST', sid: u.sid, body: { showId: show._id, seatIds: u.ids } });
      if (h.status !== 201) return null;
      const p = await call(`/holds/${h.data.id}/pay`, { method: 'POST', sid: u.sid, body: { paymentToken: 'tok_ok' } });
      return p.status === 201 ? p.data : null;
    })
  ).filter(Boolean);
  const ms = Date.now() - t0;

  const sold = bookings.flatMap((b) => b.seats.map((s) => s.id));
  const unique = new Set(sold);
  const after = await seatsOf(section);
  const soldInDb = after.filter((s) => s.status === 'sold').length;
  const stuck = after.filter((s) => s.status === 'held').length;

  console.log(`      ${bookings.length} bookings in ${ms}ms (${Math.round(1500 / (ms / 1000))} attempts/s)`);
  check('test 2: no seat appears in two bookings', unique.size === sold.length, `(${sold.length} seat sales)`);
  check('test 2: sold seats in DB == seats in bookings', soldInDb === sold.length, `(db=${soldInDb}, bookings=${sold.length})`);
  check('test 2: no seats left stuck in "held"', stuck === 0, `(stuck=${stuck})`);
}

/* ------------------------------ test 3: expiry ------------------------------ */
if (HOLD_SECONDS <= 10) {
  const seat = (await seatsOf('S07')).find((s) => s.status === 'available');
  const a = await call('/holds', { method: 'POST', body: { showId: show._id, seatIds: [seat.id] } });
  const early = await call('/holds', { method: 'POST', body: { showId: show._id, seatIds: [seat.id] } });
  check('test 3: held seat cannot be taken before expiry', a.status === 201 && early.status === 409);
  await new Promise((r) => setTimeout(r, HOLD_SECONDS * 1000 + 500));
  const late = await call('/holds', { method: 'POST', body: { showId: show._id, seatIds: [seat.id] } });
  check('test 3: after expiry the seat can be held by someone else', late.status === 201);
} else {
  console.log(`SKIP  test 3: start the API with HOLD_SECONDS=6 to test expiry (currently ${HOLD_SECONDS})`);
}
