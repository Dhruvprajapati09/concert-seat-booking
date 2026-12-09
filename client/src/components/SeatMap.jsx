import { useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { usePolling, money } from '../hooks.js';

const MAX_SEATS = 6; // the server enforces the real limit

export default function SeatMap({ show, section, onBack, onHeld, notify }) {
  const [seats, setSeats] = useState(null);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const load = async () => {
    const { seats: fresh } = await api.seats(show._id, section.section);
    setSeats(fresh);
    // Drop picks that someone else took since the last refresh, and tell the person.
    const open = new Set(fresh.filter((s) => s.status === 'available').map((s) => s.id));
    const cur = selectedRef.current;
    const kept = cur.filter((id) => open.has(id));
    if (kept.length !== cur.length) {
      setSelected(kept);
      notify('Someone just took a seat you picked. It has been removed.', 'warn');
    }
  };
  usePolling(load, [show._id, section.section], 3000);

  const rows = useMemo(() => {
    const map = new Map();
    (seats || []).forEach((s) => {
      if (!map.has(s.row)) map.set(s.row, []);
      map.get(s.row).push(s);
    });
    return [...map.entries()];
  }, [seats]);

  const byId = useMemo(() => new Map((seats || []).map((s) => [s.id, s])), [seats]);

  const toggle = (seat) => {
    if (seat.status !== 'available') return;
    if (selected.includes(seat.id)) return setSelected(selected.filter((id) => id !== seat.id));
    if (selected.length >= MAX_SEATS) return notify(`You can pick up to ${MAX_SEATS} seats at a time.`, 'warn');
    setSelected([...selected, seat.id]);
  };

  const total = selected.reduce((sum, id) => sum + (byId.get(id)?.price || 0), 0);

  const hold = async () => {
    setBusy(true);
    try {
      onHeld(await api.hold(show._id, selected));
    } catch (e) {
      if (e.status === 409) {
        const gone = new Set(e.details?.unavailableSeatIds || []);
        setSelected((cur) => cur.filter((id) => !gone.has(id)));
        notify(e.message, 'warn');
        load().catch(() => {});
      } else notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!seats) return <p className="muted">Loading seats…</p>;

  return (
    <section>
      <div className="section-head">
        <button className="ghost" onClick={onBack}>Back</button>
        <h2>Section {section.section}</h2>
        <p className="muted">{money(section.price)} per seat</p>
      </div>

      <div className="stage">Stage</div>
      <ul className="legend">
        <li><i className="seat available" /> Free</li>
        <li><i className="seat selected" /> Yours</li>
        <li><i className="seat held" /> Being bought</li>
        <li><i className="seat sold" /> Sold</li>
      </ul>

      <div className="map" role="group" aria-label={`Seats in section ${section.section}`}>
        {rows.map(([row, list]) => (
          <div className="row" key={row}>
            <span className="row-label">{row}</span>
            {list.map((s) => {
              const isSel = selected.includes(s.id);
              return (
                <button
                  key={s.id}
                  className={`seat ${isSel ? 'selected' : s.status}`}
                  disabled={s.status !== 'available' && !isSel}
                  onClick={() => toggle(s)}
                  aria-pressed={isSel}
                  aria-label={`Row ${s.row}, seat ${s.number}, ${isSel ? 'selected' : s.status}`}
                  title={`Row ${s.row} · Seat ${s.number}`}
                />
              );
            })}
          </div>
        ))}
      </div>

      <div className="bar">
        <div>
          {selected.length === 0 ? (
            <span className="muted">Pick up to {MAX_SEATS} seats</span>
          ) : (
            <>
              <strong>{selected.length} {selected.length === 1 ? 'seat' : 'seats'}</strong>
              <span className="muted"> &middot; {money(total)}</span>
            </>
          )}
        </div>
        <button className="primary" disabled={selected.length === 0 || busy} onClick={hold}>
          {busy ? 'Holding…' : 'Hold seats'}
        </button>
      </div>
    </section>
  );
}
