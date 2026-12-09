import { useState } from 'react';
import { api } from '../api.js';
import { usePolling, money } from '../hooks.js';

function level(s) {
  if (s.available === 0) return 'out';
  const ratio = s.available / s.total;
  if (ratio > 0.5) return 'plenty';
  if (ratio > 0.15) return 'some';
  return 'few';
}

export default function SectionPicker({ show, onPick }) {
  const [sections, setSections] = useState(null);

  usePolling(async () => setSections((await api.sections(show._id)).sections), [show._id], 4000);

  if (!sections) return <p className="muted">Loading sections…</p>;
  const free = sections.reduce((n, s) => n + s.available, 0);

  return (
    <section>
      <div className="stage">Stage</div>
      <div className="section-head">
        <h2>Choose a section</h2>
        <p className="muted">
          {free.toLocaleString('en-IN')} of {show.totalSeats.toLocaleString('en-IN')} seats free
        </p>
      </div>
      <ul className="legend">
        <li><i className="dot plenty" /> Lots of seats</li>
        <li><i className="dot some" /> Filling up</li>
        <li><i className="dot few" /> Almost gone</li>
        <li><i className="dot out" /> Sold out</li>
      </ul>
      <div className="sections">
        {sections.map((s) => (
          <button
            key={s.section}
            className={`tile ${level(s)}`}
            disabled={s.available === 0}
            onClick={() => onPick(s)}
            aria-label={`Section ${s.section}, ${s.available} seats free, ${money(s.price)} each`}
          >
            <strong>{s.section}</strong>
            <span>{money(s.price)}</span>
            <small>{s.available} free</small>
          </button>
        ))}
      </div>
    </section>
  );
}
