import mongoose from 'mongoose';

const showSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    venue: { type: String, required: true },
    startsAt: { type: Date, required: true },
    totalSeats: { type: Number, required: true },
  },
  { versionKey: false }
);

export const Show = mongoose.model('Show', showSchema);
