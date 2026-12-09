import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * A hold is the "cart": a set of seats reserved for one person until expiresAt.
 * active -> paying -> paid        (happy path)
 * active -> expired | released    (timeout / person gave up)
 * paying -> active                (card declined, person can retry)
 */
const holdSchema = new Schema(
  {
    show: { type: Schema.Types.ObjectId, ref: 'Show', required: true },
    sessionId: { type: String, required: true },
    seats: [{ type: Schema.Types.ObjectId, ref: 'Seat' }],
    amount: { type: Number, required: true },
    status: {
      type: String,
      enum: ['active', 'paying', 'paid', 'expired', 'released'],
      default: 'active',
    },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false, timestamps: true }
);

holdSchema.index({ sessionId: 1, status: 1 });
holdSchema.index({ status: 1, expiresAt: 1 });

export const Hold = mongoose.model('Hold', holdSchema);
