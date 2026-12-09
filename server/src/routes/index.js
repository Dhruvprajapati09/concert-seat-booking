import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { Show } from '../models/Show.js';
import { HttpError } from '../errors.js';
import { config } from '../config.js';
import {
  assertObjectId,
  createHold,
  getBooking,
  getHold,
  getSectionSeats,
  getSections,
  payForHold,
  releaseHold,
} from '../services/seatService.js';

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function sessionOf(req) {
  const sid = req.get('x-session-id');
  if (!sid || sid.length > 64) throw new HttpError(400, 'Missing x-session-id header');
  return sid;
}

const limiter = (windowMs, max) =>
  config.rateLimitEnabled
    ? rateLimit({
        windowMs,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Too many requests. Slow down and try again.' },
      })
    : (req, res, next) => next();

const readLimiter = limiter(10_000, 100); // per IP
const writeLimiter = limiter(60_000, 30);

router.get('/health', (req, res) => res.json({ ok: true }));

router.get(
  '/shows',
  readLimiter,
  wrap(async (req, res) => {
    res.json(await Show.find().sort({ startsAt: 1 }).lean());
  })
);

router.get(
  '/shows/:showId/sections',
  readLimiter,
  wrap(async (req, res) => {
    res.json({ sections: await getSections(req.params.showId), maxSeatsPerHold: config.maxSeatsPerHold });
  })
);

router.get(
  '/shows/:showId/sections/:section/seats',
  readLimiter,
  wrap(async (req, res) => {
    res.json({ seats: await getSectionSeats(req.params.showId, req.params.section) });
  })
);

router.post(
  '/holds',
  writeLimiter,
  wrap(async (req, res) => {
    const hold = await createHold({
      showId: req.body?.showId,
      seatIds: req.body?.seatIds,
      sessionId: sessionOf(req),
    });
    res.status(201).json(hold);
  })
);

router.get(
  '/holds/:id',
  readLimiter,
  wrap(async (req, res) => {
    res.json(await getHold(req.params.id, sessionOf(req)));
  })
);

router.post(
  '/holds/:id/pay',
  writeLimiter,
  wrap(async (req, res) => {
    const token = typeof req.body?.paymentToken === 'string' ? req.body.paymentToken : '';
    if (!token) throw new HttpError(400, 'Missing payment token');
    res.status(201).json(await payForHold({ holdId: req.params.id, sessionId: sessionOf(req), paymentToken: token }));
  })
);

router.delete(
  '/holds/:id',
  writeLimiter,
  wrap(async (req, res) => {
    res.json(await releaseHold(req.params.id, sessionOf(req)));
  })
);

router.get(
  '/bookings/:id',
  readLimiter,
  wrap(async (req, res) => {
    assertObjectId(req.params.id, 'booking id');
    res.json(await getBooking(req.params.id, sessionOf(req)));
  })
);

export default router;
