import { useEffect, useMemo, useRef, useState } from 'react';

/** Poll `fn` while the tab is visible. Random jitter stops everyone refreshing in lockstep. */
export function usePolling(fn, deps, intervalMs) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    let stopped = false;
    let timer;
    const tick = async () => {
      if (!document.hidden) {
        try {
          await saved.current();
        } catch {
          /* the next tick will retry */
        }
      }
      if (!stopped) timer = setTimeout(tick, intervalMs + Math.random() * 800);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Seconds left until expiresAt, corrected for the gap between this device's clock and the server's. */
export function useCountdown(expiresAt, serverNow) {
  const offset = useMemo(() => Date.parse(serverNow) - Date.now(), [serverNow]);
  const calc = () => Math.max(0, Date.parse(expiresAt) - (Date.now() + offset));
  const [ms, setMs] = useState(calc);
  useEffect(() => {
    setMs(calc());
    const t = setInterval(() => setMs(calc()), 250);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt, offset]);
  return ms;
}

export const money = (n) => '₹' + n.toLocaleString('en-IN');
