import crypto from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Mock payment gateway. In production this is Stripe / Razorpay etc.
 * `idempotencyKey` (the hold id) is what you would pass to the gateway so a retried
 * request can never charge the card twice.
 */
export async function chargeCard({ amount, paymentToken, idempotencyKey }) {
  await sleep(300 + Math.random() * 500);
  if (paymentToken === 'tok_fail') {
    const err = new Error('Card declined');
    err.code = 'CARD_DECLINED';
    throw err;
  }
  const ref = 'pay_' + crypto.createHash('sha1').update(String(idempotencyKey)).digest('hex').slice(0, 16);
  return { ref, amount };
}

export async function refund({ ref }) {
  await sleep(100);
  console.warn(`[payment] refunded ${ref}`);
}
