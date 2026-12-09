import mongoose from 'mongoose';

const { Schema } = mongoose;

const bookingSchema = new Schema(
  {
    show: { type: Schema.Types.ObjectId, ref: 'Show', required: true },
    // unique: paying twice for the same hold can only ever create one booking (idempotency)
    hold: { type: Schema.Types.ObjectId, ref: 'Hold', required: true, unique: true },
    sessionId: { type: String, required: true },
    seats: [{ type: Schema.Types.ObjectId, ref: 'Seat' }],
    amount: { type: Number, required: true },
    paymentRef: { type: String, required: true },
  },
  { versionKey: false, timestamps: true }
);

export const Booking = mongoose.model('Booking', bookingSchema);
