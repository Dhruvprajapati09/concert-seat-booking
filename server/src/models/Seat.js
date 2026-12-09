import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * One document per seat. Every state change is a single conditional update on this
 * document, and MongoDB guarantees single-document updates are atomic. That is the whole
 * "never sold twice" guarantee: two people can never both win the same conditional update.
 *
 * status:        available | held | sold
 * holdExpiresAt: when a hold stops being valid. A held seat whose holdExpiresAt is in the
 *                past is treated as available everywhere (reads and writes), so expiry
 *                works even if the cleanup job is down.
 */
const seatSchema = new Schema(
  {
    show: { type: Schema.Types.ObjectId, ref: 'Show', required: true },
    section: { type: String, required: true },
    row: { type: Number, required: true },
    number: { type: Number, required: true },
    price: { type: Number, required: true },
    status: { type: String, enum: ['available', 'held', 'sold'], default: 'available' },
    holdId: { type: Schema.Types.ObjectId, default: null },
    holdExpiresAt: { type: Date, default: null },
    bookingId: { type: Schema.Types.ObjectId, default: null },
  },
  { versionKey: false }
);

// A seat exists once per show.
seatSchema.index({ show: 1, section: 1, row: 1, number: 1 }, { unique: true });
// Sweeper: find expired holds fast.
seatSchema.index({ status: 1, holdExpiresAt: 1 });
// Release / confirm all seats of one hold.
seatSchema.index({ holdId: 1 }, { sparse: true });

export const Seat = mongoose.model('Seat', seatSchema);
