import mongoose from 'mongoose';
import { Seat } from '../models/Seat.js';
import { Hold } from '../models/Hold.js';
import { Booking } from '../models/Booking.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { cached } from './cache.js';
import { chargeCard, refund } from './payment.js';

const { Types } = mongoose;
const RESET = { status: 'available', holdId: null, holdExpiresAt: null };

export function assertObjectId(id, name = 'id') {
  const ok = typeof id === 'string' && Types.ObjectId.isValid(id) && String(new Types.ObjectId(id)) === id;
  if (!ok) throw new HttpError(400, `Invalid ${name}`);
}

/* -------------------------------------------------------------------------- */
/* Reads (cached, may be ~1.5s stale: that is fine, writes are the source of  */
/* truth)                                                                     */
/* -------------------------------------------------------------------------- */

export function getSections(showId) {
  assertObjectId(showId, 'showId');
  return cached(`sections:${showId}`, config.cacheTtlMs, async () => {
    const now = new Date();
    const rows = await Seat.aggregate([
      { $match: { show: new Types.ObjectId(showId) } },
      {
        $group: {
          _id: '$section',
          price: { $first: '$price' },
          total: { $sum: 1 },
          sold: { $sum: { $cond: [{ $eq: ['$status', 'sold'] }, 1, 0] } },
          held: {
            $sum: {
              $cond: [{ $and: [{ $eq: ['$status', 'held'] }, { $gt: ['$holdExpiresAt', now] }] }, 1, 0],
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    return rows.map((r) => ({
      section: r._id,
      price: r.price,
      total: r.total,
      sold: r.sold,
      held: r.held,
      available: r.total - r.sold - r.held,
    }));
  });
}

export function getSectionSeats(showId, section) {
  assertObjectId(showId, 'showId');
  if (typeof section !== 'string' || section.length > 20) throw new HttpError(400, 'Invalid section');
  return cached(`seats:${showId}:${section}`, config.cacheTtlMs, async () => {
    const now = new Date();
    const seats = await Seat.find({ show: showId, section }, 'row number price status holdExpiresAt')
      .sort({ row: 1, number: 1 })
      .lean();
    return seats.map((s) => ({
      id: String(s._id),
      row: s.row,
      number: s.number,
      price: s.price,
      // an expired hold is available again, even before the sweeper has touched it
      status: s.status === 'held' && s.holdExpiresAt <= now ? 'available' : s.status,
    }));
  });
}

/* -------------------------------------------------------------------------- */
/* Holds                                                                      */
/* -------------------------------------------------------------------------- */

async function serializeHold(hold) {
  const seats = await Seat.find({ _id: { $in: hold.seats } }, 'section row number price').lean();
  const now = new Date();
  return {
    id: String(hold._id),
    showId: String(hold.show),
    status: hold.status === 'active' && hold.expiresAt <= now ? 'expired' : hold.status,
    expiresAt: hold.expiresAt.toISOString(),
    serverNow: now.toISOString(),
    amount: hold.amount,
    seats: seats
      .sort((a, b) => a.section.localeCompare(b.section) || a.row - b.row || a.number - b.number)
      .map((s) => ({ id: String(s._id), section: s.section, row: s.row, number: s.number, price: s.price })),
  };
}

/**
 * Hold a set of seats, all or nothing.
 *
 * 1. One updateMany grabs every seat that is free (available, or held with an expired hold).
 *    Each seat is updated atomically, so a seat can only ever be grabbed by one caller.
 * 2. If we did not get every seat, we give back the ones we did get (only those carrying OUR
 *    holdId, so we can never free someone else's seat) and report which seats were taken.
 *
 * No transactions or locks are needed, so this works on a standalone MongoDB and scales
 * horizontally across any number of API servers.
 */
export async function createHold({ showId, seatIds, sessionId }) {
  assertObjectId(showId, 'showId');
  if (!Array.isArray(seatIds) || seatIds.length === 0) throw new HttpError(400, 'Pick at least one seat');
  const ids = [...new Set(seatIds)];
  if (ids.length > config.maxSeatsPerHold) {
    throw new HttpError(400, `You can hold at most ${config.maxSeatsPerHold} seats at a time`);
  }
  ids.forEach((id) => assertObjectId(id, 'seat id'));

  // Anti-hoarding: a person has one active hold. Starting a new one releases the old one.
  await releaseSessionHolds(sessionId);

  const holdId = new Types.ObjectId();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.holdMs);

  const result = await Seat.updateMany(
    {
      _id: { $in: ids },
      show: showId,
      $or: [{ status: 'available' }, { status: 'held', holdExpiresAt: { $lte: now } }],
    },
    { $set: { status: 'held', holdId, holdExpiresAt: expiresAt } }
  );

  if (result.modifiedCount !== ids.length) {
    // Roll back what we managed to grab.
    await Seat.updateMany({ holdId, status: 'held' }, { $set: RESET });
    const taken = await Seat.find(
      {
        _id: { $in: ids },
        $or: [{ status: 'sold' }, { status: 'held', holdExpiresAt: { $gt: now } }],
      },
      '_id'
    ).lean();
    throw new HttpError(409, 'Some of those seats were just taken. Pick different seats.', {
      unavailableSeatIds: taken.map((s) => String(s._id)),
    });
  }

  const seats = await Seat.find({ holdId }, 'price').lean();
  const hold = await Hold.create({
    _id: holdId,
    show: showId,
    sessionId,
    seats: ids,
    amount: seats.reduce((sum, s) => sum + s.price, 0),
    expiresAt,
  });
  return serializeHold(hold);
}

async function loadOwnedHold(holdId, sessionId) {
  assertObjectId(holdId, 'hold id');
  const hold = await Hold.findById(holdId);
  // 404 (not 403) so people cannot probe for other people's holds
  if (!hold || hold.sessionId !== sessionId) throw new HttpError(404, 'Hold not found');
  return hold;
}

export async function getHold(holdId, sessionId) {
  return serializeHold(await loadOwnedHold(holdId, sessionId));
}

export async function releaseHold(holdId, sessionId) {
  const hold = await loadOwnedHold(holdId, sessionId);
  if (hold.status === 'paying') throw new HttpError(409, 'Payment is in progress');
  if (hold.status !== 'active') return { released: false, status: hold.status };

  // Flip the hold first; only the caller that wins this flip frees the seats.
  const flipped = await Hold.findOneAndUpdate({ _id: hold._id, status: 'active' }, { $set: { status: 'released' } });
  if (flipped) await Seat.updateMany({ holdId: hold._id, status: 'held' }, { $set: RESET });
  return { released: Boolean(flipped) };
}

async function releaseSessionHolds(sessionId) {
  const active = await Hold.find({ sessionId, status: 'active' }, '_id').lean();
  for (const { _id } of active) {
    const flipped = await Hold.findOneAndUpdate({ _id, status: 'active' }, { $set: { status: 'released' } });
    if (flipped) await Seat.updateMany({ holdId: _id, status: 'held' }, { $set: RESET });
  }
}

/* -------------------------------------------------------------------------- */
/* Payment                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Pay for a hold.
 *
 *  1. Lock the hold (active -> paying) only if it has not expired. Only one request can win.
 *  2. Push the seats' expiry out by a short grace period so a slow card page cannot make
 *     the seats expire (and be resold) while the money is being taken.
 *  3. Charge the card (idempotent on the hold id).
 *  4. Atomically flip every seat held -> sold, create the booking, mark the hold paid.
 *
 *  Paying again for a paid hold returns the same booking (safe retries / double clicks).
 */
export async function payForHold({ holdId, sessionId, paymentToken }) {
  const hold = await loadOwnedHold(holdId, sessionId);

  if (hold.status === 'paid') {
    const booking = await Booking.findOne({ hold: hold._id });
    if (booking) return serializeBooking(booking);
  }
  if (hold.status === 'paying') throw new HttpError(409, 'Payment is already in progress');

  const now = new Date();
  const locked = await Hold.findOneAndUpdate(
    { _id: hold._id, sessionId, status: 'active', expiresAt: { $gt: now } },
    { $set: { status: 'paying' } },
    { new: true }
  );
  if (!locked) throw new HttpError(410, 'Your hold expired. Pick your seats again.');

  const graceUntil = new Date(Math.max(locked.expiresAt.getTime(), now.getTime() + config.paymentGraceMs));
  const extended = await Seat.updateMany(
    { holdId: locked._id, status: 'held', holdExpiresAt: { $gt: now } },
    { $set: { holdExpiresAt: graceUntil } }
  );
  if (extended.modifiedCount !== locked.seats.length) {
    await Hold.updateOne({ _id: locked._id }, { $set: { status: 'expired' } });
    await Seat.updateMany({ holdId: locked._id, status: 'held' }, { $set: RESET });
    throw new HttpError(410, 'Your hold expired. Pick your seats again.');
  }

  let payment;
  try {
    payment = await chargeCard({ amount: locked.amount, paymentToken, idempotencyKey: String(locked._id) });
  } catch (err) {
    // Card declined: give the person their remaining time back so they can retry.
    await Hold.updateOne({ _id: locked._id }, { $set: { status: 'active' } });
    await Seat.updateMany({ holdId: locked._id, status: 'held' }, { $set: { holdExpiresAt: locked.expiresAt } });
    throw new HttpError(402, 'Payment failed. Check your card and try again.');
  }

  const bookingId = new Types.ObjectId();
  const sold = await Seat.updateMany(
    { holdId: locked._id, status: 'held' },
    { $set: { status: 'sold', bookingId, holdExpiresAt: null } }
  );

  if (sold.modifiedCount !== locked.seats.length) {
    // Only possible if the payment took longer than the grace period AND someone else grabbed
    // a seat. Undo and refund: nobody is charged for a seat they do not get.
    await Seat.updateMany({ holdId: locked._id, bookingId }, { $set: { ...RESET, bookingId: null } });
    await refund({ ref: payment.ref });
    await Hold.updateOne({ _id: locked._id }, { $set: { status: 'expired' } });
    throw new HttpError(410, 'Your seats expired during payment. You have not been charged.');
  }

  const booking = await Booking.create({
    _id: bookingId,
    show: locked.show,
    hold: locked._id,
    sessionId,
    seats: locked.seats,
    amount: locked.amount,
    paymentRef: payment.ref,
  });
  await Hold.updateOne({ _id: locked._id }, { $set: { status: 'paid' } });
  return serializeBooking(booking);
}

async function serializeBooking(booking) {
  const seats = await Seat.find({ _id: { $in: booking.seats } }, 'section row number price').lean();
  return {
    id: String(booking._id),
    showId: String(booking.show),
    amount: booking.amount,
    paymentRef: booking.paymentRef,
    createdAt: booking.createdAt,
    seats: seats
      .sort((a, b) => a.section.localeCompare(b.section) || a.row - b.row || a.number - b.number)
      .map((s) => ({ id: String(s._id), section: s.section, row: s.row, number: s.number, price: s.price })),
  };
}

export async function getBooking(bookingId, sessionId) {
  assertObjectId(bookingId, 'booking id');
  const booking = await Booking.findById(bookingId);
  if (!booking || booking.sessionId !== sessionId) throw new HttpError(404, 'Booking not found');
  return serializeBooking(booking);
}

/* -------------------------------------------------------------------------- */
/* Cleanup job                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Housekeeping only: makes the database tidy and the counters exact.
 * Expiry is already enforced by the `holdExpiresAt <= now` checks above, so if this job
 * is slow, down, or running on several servers at once, nothing breaks (it is idempotent).
 */
export async function sweepExpired() {
  const now = new Date();
  const seats = await Seat.updateMany({ status: 'held', holdExpiresAt: { $lte: now } }, { $set: RESET });
  const holds = await Hold.updateMany(
    { status: 'active', expiresAt: { $lte: now } },
    { $set: { status: 'expired' } }
  );
  return { seats: seats.modifiedCount, holds: holds.modifiedCount };
}
