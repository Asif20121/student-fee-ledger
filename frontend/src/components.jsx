import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { uuid } from './util.js';

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Mouse-responsive CSS 3D tilt. Pure CSS transform, no WebGL; disabled for touch and reduced-motion. */
export function Tilt({ children, className = '', max = 6 }) {
  const ref = useRef(null);
  const move = (e) => {
    if (e.pointerType !== 'mouse' || reduced() || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.transform = `perspective(900px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg)`;
    ref.current.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(0)}%`);
    ref.current.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(0)}%`);
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ''; };
  return <div ref={ref} className={'tilt ' + className} onPointerMove={move} onPointerLeave={leave}>{children}</div>;
}

export function Counter({ value, format = (n) => n.toLocaleString('en-IN'), duration = 700 }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) { setV(value); from.current = value; return undefined; }
    const a = from.current, b = value, t0 = performance.now();
    let raf;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / duration);
      setV(Math.round(a + (b - a) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span aria-label={format(value)}>{format(v)}</span>;
}

export function StatCard({ label, value, format, icon: Icon, tone = 'blue', sub }) {
  return (
    <Tilt className={`stat tone-${tone}`}>
      <div className="stat-icon" aria-hidden="true">{Icon && <Icon size={20} />}</div>
      <div className="stat-label">{label}</div>
      <div className="stat-value"><Counter value={value} format={format} /></div>
      {sub && <div className="stat-sub">{sub}</div>}
    </Tilt>
  );
}

export const Skeleton = ({ h = 16, w = '100%', r = 8 }) => <div className="skel" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />;
export const SkeletonCard = ({ lines = 3 }) => (
  <div className="card" role="status" aria-label="লোড হচ্ছে">
    <Skeleton h={20} w="40%" />{Array.from({ length: lines }, (_, i) => <div key={i} style={{ marginTop: 12 }}><Skeleton h={14} w={`${90 - i * 12}%`} /></div>)}
  </div>
);

export const Avatar = ({ name }) => <span className="avatar" aria-hidden="true">{(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')}</span>;
export const Badge = ({ kind, children }) => <span className={'badge ' + kind}>{children}</span>;
export const Progress = ({ value, max, label }) => {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 100;
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <div className="progress-bar" style={{ width: pct + '%' }} /><span className="progress-text">{pct}%</span>
    </div>
  );
};

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const f = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>{children}
      </div>
    </div>
  );
}

const ToastCtx = createContext({ push: () => {} });
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((type, text) => {
    const id = uuid();
    setItems((i) => [...i, { id, type, text }]);
    setTimeout(() => setItems((i) => i.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => <div key={t.id} className={'toast ' + t.type}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
