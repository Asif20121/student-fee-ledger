import { useCallback, useEffect, useRef, useState } from 'react';

const TZ = 'Asia/Dhaka';
export const money = (n) => `৳ ${Number(n ?? 0).toLocaleString('en-IN')}`;

// every timestamp is shown in Bangladesh time, whatever the browser's timezone is
export const fmtDhaka = (iso) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
      }).format(new Date(iso))
    : '';

export const todayDhaka = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

// <input type="datetime-local"> value -> ISO string that is explicitly Bangladesh time (+06:00)
export const dhakaInputToIso = (v) => (v ? `${v.length === 16 ? v + ':00' : v}+06:00` : undefined);

export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

export function useLoad(fn, deps) {
  const [s, set] = useState({ data: null, error: null, loading: true });
  const n = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(async () => {
    const id = ++n.current;
    set((p) => ({ ...p, loading: true, error: null }));
    try {
      const data = await fn();
      if (id === n.current) set({ data, error: null, loading: false });
    } catch (e) {
      if (id === n.current) set({ data: null, error: e.message, loading: false });
    }
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...s, reload: run };
}
