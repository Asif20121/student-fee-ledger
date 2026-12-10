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

export function lastDays(n) {
  const base = new Date(todayDhaka() + 'T00:00:00Z');
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base); d.setUTCDate(d.getUTCDate() - (n - 1 - i)); return d.toISOString().slice(0, 10);
  });
}
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?';
export const dueStatus = (s) => (s.due <= 0 ? ['clear', 'পরিশোধিত'] : s.totalPaid > 0 ? ['partial', 'আংশিক'] : ['unpaid', 'বাকি']);

// GET /students answers either a paged object or (older backend) a plain array: accept both
export function normStudents(res) {
  if (Array.isArray(res)) {
    const sum = (k) => res.reduce((a, r) => a + r[k], 0);
    return { items: res, total: res.length, page: 1, pageSize: res.length || 1, totalPayable: sum('totalPayable'), totalPaid: sum('totalPaid'), totalDue: sum('due') };
  }
  return res;
}
