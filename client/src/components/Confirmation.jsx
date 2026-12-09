import { money } from '../hooks.js';

export default function Confirmation({ booking, show, onAgain }) {
  return (
    <section className="done">
      <h2>You're going.</h2>
      <p className="muted">
        Booking <code>{booking.id.slice(-8)}</code> &middot; paid {money(booking.amount)}
        {show ? ` · ${show.name}` : ''}
      </p>
      <div className="ticket-list">
        {booking.seats.map((s) => (
          <div className="ticket stub" key={s.id}>
            <div>
              <strong>Section {s.section}</strong>
              <span>Row {s.row} &middot; Seat {s.number}</span>
            </div>
            <b>{money(s.price)}</b>
          </div>
        ))}
      </div>
      <button className="primary" onClick={onAgain}>Book more seats</button>
    </section>
  );
}
