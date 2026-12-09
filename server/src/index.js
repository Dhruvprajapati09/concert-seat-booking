import mongoose from 'mongoose';
import { config } from './config.js';
import { createApp } from './app.js';
import { startSweeper } from './jobs/sweeper.js';
import { Seat } from './models/Seat.js';
import { Hold } from './models/Hold.js';
import { Booking } from './models/Booking.js';
import { Show } from './models/Show.js';

async function main() {
  await mongoose.connect(config.mongoUri, { maxPoolSize: 50 });
  await Promise.all([Show.init(), Seat.init(), Hold.init(), Booking.init()]); // make sure indexes exist
  console.log('MongoDB connected');

  const stopSweeper = startSweeper();
  const server = createApp().listen(config.port, () => {
    console.log(`API listening on http://localhost:${config.port}  (hold = ${config.holdMs / 1000}s)`);
  });

  const shutdown = async () => {
    stopSweeper();
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start', err);
  process.exit(1);
});
