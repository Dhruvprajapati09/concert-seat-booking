import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useCountdown, money } from '../hooks.js';

const fmt = (ms) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function Checkout({ hold, onPaid, onLeave }) {
  const left = useCountdown(hold.expiresAt, hold.serverNow);
  const [name, setName] = useState('');
  const [card, setCard] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // The server is the judge of expiry; this just reacts when our countdown reaches zero.
  useEffect(() => {
    if (left === 0 && !busy) onLeave('Your hold expired and the seats were released. Pick them again.', 'warn');
  }, [left, busy, onLeave]);

  const pay = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // A real app tokenises the card in the browser with the payment provider.
      // Here a card number ending in 0000 simulates a decline.
      const token = card.replace(/\s/g, '').endsWith('0000') ? 'tok_fail' : 'tok_ok';
      onPaid(await api.pay(hold.id, token));
    } catch (err) {
      if (err.status === 410) onLeave(err.message, 'warn');
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    try {
      await api.release(hold.id);
    } catch {
      /* it will expire on its own */
    }
    onLeave('Seats released.', 'info');
  };

  return (
    <section className="checkout">
      <div className={`timer ${left < 60_000 ? 'urgent' : ''}`} role="timer" aria-live="off">
        <span>Seats held for</span>
        <strong>{fmt(left)}</strong>
      </div>

      <div className="ticket-list">
        {hold.seats.map((s) => (
          <div className="ticket" key={s.id}>
            <div>
              <strong>Section {s.section}</strong>
              <span>Row {s.row} &middot; Seat {s.number}</span>
            </div>
            <b>{money(s.price)}</b>
          </div>
        ))}
        <div className="ticket total">
          <span>Total</span>
          <b>{money(hold.amount)}</b>
        </div>
      </div>

      <form onSubmit={pay} className="pay">
        <label>
          Name on card
          <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="cc-name" />
        </label>
        <label>
          Card number
          <input
            value={card}
            onChange={(e) => setCard(e.target.value)}
            inputMode="numeric"
            placeholder="4242 4242 4242 4242"
            required
            minLength={8}
            autoComplete="cc-number"
          />
        </label>
        <p className="muted hint">Demo only: a card number ending in 0000 is declined.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="ghost" onClick={cancel} disabled={busy}>Release seats</button>
          <button className="primary" disabled={busy}>{busy ? 'Paying…' : `Pay ${money(hold.amount)}`}</button>
        </div>
      </form>
    </section>
  );
}
