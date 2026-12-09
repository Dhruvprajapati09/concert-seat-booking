import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import SectionPicker from './components/SectionPicker.jsx';
import SeatMap from './components/SeatMap.jsx';
import Checkout from './components/Checkout.jsx';
import Confirmation from './components/Confirmation.jsx';

export default function App() {
  const [show, setShow] = useState(null);
  const [view, setView] = useState('sections'); // sections | seats | checkout | done
  const [section, setSection] = useState(null);
  const [hold, setHold] = useState(null);
  const [booking, setBooking] = useState(null);
  const [notice, setNotice] = useState(null);

  const notify = useCallback((text, type = 'info') => setNotice({ text, type, at: Date.now() }), []);

  useEffect(() => {
    api.shows().then((s) => setShow(s[0] || null)).catch((e) => notify(e.message, 'error'));
  }, [notify]);

  // Come back to an unfinished checkout after a refresh.
  useEffect(() => {
    const id = localStorage.getItem('activeHold');
    if (!id) return;
    api
      .getHold(id)
      .then((h) => {
        if (h.status === 'active') {
          setHold(h);
          setView('checkout');
        } else localStorage.removeItem('activeHold');
      })
      .catch(() => localStorage.removeItem('activeHold'));
  }, []);

  const goHeld = (h) => {
    localStorage.setItem('activeHold', h.id);
    setHold(h);
    setView('checkout');
    setNotice(null);
  };
  const leaveCheckout = (text, type) => {
    localStorage.removeItem('activeHold');
    setHold(null);
    setView(section ? 'seats' : 'sections');
    if (text) notify(text, type);
  };
  const goPaid = (b) => {
    localStorage.removeItem('activeHold');
    setHold(null);
    setBooking(b);
    setView('done');
    setNotice(null);
  };
  const startOver = () => {
    setBooking(null);
    setSection(null);
    setView('sections');
  };

  return (
    <div className="shell">
      <header className="masthead">
        <div>
          <h1>{show ? show.name : 'Concert seat booking'}</h1>
          {show && (
            <p className="sub">
              {show.venue} &middot; {new Date(show.startsAt).toLocaleDateString(undefined, { dateStyle: 'long' })}
            </p>
          )}
        </div>
        {view !== 'sections' && view !== 'checkout' && view !== 'done' && (
          <button className="ghost" onClick={() => setView('sections')}>
            All sections
          </button>
        )}
      </header>

      {notice && (
        <div className={`notice ${notice.type}`} role="status" key={notice.at}>
          {notice.text}
          <button className="x" aria-label="Dismiss" onClick={() => setNotice(null)}>
            &times;
          </button>
        </div>
      )}

      {!show && !notice && <p className="muted">Loading the show…</p>}

      {show && view === 'sections' && (
        <SectionPicker
          show={show}
          onPick={(s) => {
            setSection(s);
            setView('seats');
          }}
        />
      )}
      {show && view === 'seats' && section && (
        <SeatMap show={show} section={section} onBack={() => setView('sections')} onHeld={goHeld} notify={notify} />
      )}
      {view === 'checkout' && hold && (
        <Checkout hold={hold} onPaid={goPaid} onLeave={leaveCheckout} />
      )}
      {view === 'done' && booking && <Confirmation booking={booking} show={show} onAgain={startOver} />}
    </div>
  );
}
