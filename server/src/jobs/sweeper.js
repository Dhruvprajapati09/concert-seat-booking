import { config } from '../config.js';
import { sweepExpired } from '../services/seatService.js';

export function startSweeper() {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const { seats, holds } = await sweepExpired();
      if (seats || holds) console.log(`[sweeper] released ${seats} seats, expired ${holds} holds`);
    } catch (err) {
      console.error('[sweeper] failed', err.message);
    } finally {
      running = false;
    }
  }, config.sweepIntervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
