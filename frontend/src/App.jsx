import { createContext, useCallback, useEffect, useState } from 'react';
import { LayoutDashboard, Menu, Moon, PanelLeftClose, PanelLeftOpen, Receipt, Settings, Sun, UserPlus, Users } from 'lucide-react';
import { api } from './api.js';
import { ToastProvider } from './components.jsx';
import { ErrorBox } from './ui.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Setup from './pages/Setup.jsx';
import Admission from './pages/Admission.jsx';
import Students from './pages/Students.jsx';
import StudentDetail from './pages/StudentDetail.jsx';
import Collections from './pages/Collections.jsx';

export const BranchCtx = createContext({ branch: null, branches: [], reload: () => {} });

function useHash() {
  const [h, setH] = useState(location.hash || '#/dashboard');
  useEffect(() => {
    const f = () => { setH(location.hash || '#/dashboard'); window.scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return h;
}
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

const NAV = [
  ['/dashboard', 'Dashboard', LayoutDashboard],
  ['/students', 'Student তালিকা', Users],
  ['/admission', 'ভর্তি', UserPlus],
  ['/collections', 'দৈনিক collection', Receipt],
  ['/setup', 'Setup (admin)', Settings],
];

export default function App() {
  const hash = useHash();
  const [branches, setBranches] = useState([]);
  const [err, setErr] = useState('');
  const [branchId, setBranchId] = useState(() => store.get('branchId', ''));
  const [theme, setTheme] = useState(() => store.get('theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  const [collapsed, setCollapsed] = useState(() => store.get('collapsed', '0') === '1');
  const [drawer, setDrawer] = useState(false);

  useEffect(() => { document.documentElement.dataset.theme = theme; store.set('theme', theme); }, [theme]);
  const reload = useCallback(async () => {
    try { setBranches(await api('/branches')); setErr(''); } catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { setDrawer(false); }, [hash]);

  const branch = branches.find((b) => b.id === branchId) || null;
  const pick = (id) => { setBranchId(id); store.set('branchId', id); };
  const toggleCollapse = () => setCollapsed((c) => { store.set('collapsed', c ? '0' : '1'); return !c; });

  const path = hash.replace(/^#/, '');
  let page, title;
  if (path.startsWith('/students/')) { page = <StudentDetail id={path.split('/')[2]} />; title = 'Student-এর হিসাব'; }
  else if (path === '/admission') { page = <Admission />; title = 'নতুন ভর্তি'; }
  else if (path === '/collections') { page = <Collections />; title = 'দৈনিক collection'; }
  else if (path === '/setup') { page = <Setup />; title = 'Setup (admin)'; }
  else if (path === '/students') { page = <Students />; title = 'Student তালিকা'; }
  else { page = <Dashboard />; title = 'Dashboard'; }
  const activeKey = path.startsWith('/students') ? '/students' : path || '/dashboard';

  return (
    <ToastProvider>
      <a className="skip" href="#main">মূল অংশে যান</a>
      <div className={`shell ${collapsed ? 'collapsed' : ''} ${drawer ? 'drawer-open' : ''}`}>
        <aside className="sidebar" aria-label="প্রধান মেনু">
          <div className="brand"><span className="logo" aria-hidden="true">৳</span><strong>Fee Ledger</strong></div>
          <nav>
            {NAV.map(([to, label, Icon]) => (
              <a key={to} href={'#' + to} className={activeKey === to ? 'active' : ''} aria-current={activeKey === to ? 'page' : undefined} title={label}>
                <Icon size={19} aria-hidden="true" /><span>{label}</span>
              </a>
            ))}
          </nav>
          <button className="collapse" onClick={toggleCollapse} aria-label={collapsed ? 'Sidebar খুলুন' : 'Sidebar ছোট করুন'}>
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>ছোট করুন</span>
          </button>
        </aside>
        {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}

        <div className="content">
          <header className="topbar">
            <button className="icon-btn menu" onClick={() => setDrawer(true)} aria-label="মেনু খুলুন"><Menu size={20} /></button>
            <h1>{title}</h1>
            <div className="top-actions">
              <label className="branchpick">
                <span className="sr">Cashier-এর branch</span>
                <select value={branch?.id || ''} onChange={(e) => pick(e.target.value)} aria-label="Cashier-এর branch">
                  <option value="">— branch বাছাই করুন —</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <span className="profile" title={branch ? branch.name : 'Branch বাছাই হয়নি'}>
                <span className="avatar" aria-hidden="true">{branch ? branch.name[0].toUpperCase() : '?'}</span>
                <span className="who"><b>Cashier</b><small>{branch ? branch.name : '—'}</small></span>
              </span>
            </div>
          </header>

          <main id="main">
            <ErrorBox error={err} />
            {!branch && path !== '/setup' && path !== '/dashboard' && (
              <div className="msg warn">উপরের dropdown থেকে আপনার branch বাছাই করুন। Branch না থাকলে আগে “Setup” থেকে তৈরি করুন।</div>
            )}
            <BranchCtx.Provider value={{ branch, branches, reload }}>
              <div className="page" key={path}>{page}</div>
            </BranchCtx.Provider>
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
