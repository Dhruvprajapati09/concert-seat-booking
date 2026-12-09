import 'dotenv/config';

const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 5000),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/seat_booking',
  holdMs: num(process.env.HOLD_SECONDS, 300) * 1000,
  paymentGraceMs: num(process.env.PAYMENT_GRACE_SECONDS, 60) * 1000,
  maxSeatsPerHold: num(process.env.MAX_SEATS_PER_HOLD, 6),
  sweepIntervalMs: num(process.env.SWEEP_INTERVAL_MS, 5000),
  cacheTtlMs: num(process.env.CACHE_TTL_MS, 1500),
  rateLimitEnabled: process.env.RATE_LIMIT !== 'off',
};
