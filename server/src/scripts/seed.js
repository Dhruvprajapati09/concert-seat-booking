import mongoose from 'mongoose';
import { config } from '../config.js';
import { Show } from '../models/Show.js';
import { Seat } from '../models/Seat.js';
import { Hold } from '../models/Hold.js';
import { Booking } from '../models/Booking.js';

// 50 sections x 20 rows x 50 seats = 50,000 seats
const SECTIONS = 50;
const ROWS = 20;
const SEATS_PER_ROW = 50;

const priceFor = (n) => (n <= 10 ? 150 : n <= 30 ? 100 : 60);

await mongoose.connect(config.mongoUri);
await Promise.all([Show.init(), Seat.init(), Hold.init(), Booking.init()]);

if (process.argv.includes('--reset') || (await Show.countDocuments()) === 0) {
  await Promise.all([Show.deleteMany({}), Seat.deleteMany({}), Hold.deleteMany({}), Booking.deleteMany({})]);

  const show = await Show.create({
    name: 'Neon Harbour: Final Night',
    venue: 'Riverfront Arena',
    startsAt: new Date(Date.now() + 14 * 24 * 3600 * 1000),
    totalSeats: SECTIONS * ROWS * SEATS_PER_ROW,
  });

  let batch = [];
  let inserted = 0;
  for (let s = 1; s <= SECTIONS; s++) {
    const section = 'S' + String(s).padStart(2, '0');
    for (let r = 1; r <= ROWS; r++) {
      for (let n = 1; n <= SEATS_PER_ROW; n++) {
        batch.push({ show: show._id, section, row: r, number: n, price: priceFor(s), status: 'available' });
        if (batch.length === 5000) {
          await Seat.insertMany(batch, { ordered: false, lean: true });
          inserted += batch.length;
          batch = [];
        }
      }
    }
  }
  if (batch.length) {
    await Seat.insertMany(batch, { ordered: false, lean: true });
    inserted += batch.length;
  }
  console.log(`Seeded "${show.name}" with ${inserted} seats (show id ${show._id})`);
} else {
  console.log('Already seeded. Run with --reset to wipe and re-seed.');
}

await mongoose.disconnect();
