import { createContext, useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { ErrorBox } from './ui.jsx';
import Setup from './pages/Setup.jsx';
import Admission from './pages/Admission.jsx';
import Students from './pages/Students.jsx';
import StudentDetail from './pages/StudentDetail.jsx';
import Collections from './pages/Collections.jsx';

export const BranchCtx = createContext({ branch: null, branches: [], reload: () => {} });

function useHash() {
  const [h, setH] = useState(location.hash || '#/students');
  useEffect(() => {
    const f = () => setH(location.hash || '#/students');
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return h;
}

const NAV = [
  ['#/students', 'Student তালিকা'],
  ['#/admission', 'ভর্তি'],
  ['#/collections', 'দৈনিক collection'],
  ['#/setup', 'Setup (admin)'],
];

export default function App() {
  const hash = useHash();
  const [branches, setBranches] = useState([]);
  const [err, setErr] = useState('');
  const [branchId, setBranchId] = useState(() => { try { return localStorage.getItem('branchId') || ''; } catch { return ''; } });

  const reload = useCallback(async () => {
    try { setBranches(await api('/branches')); setErr(''); } catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const branch = branches.find((b) => b.id === branchId) || null;
  const pick = (id) => { setBranchId(id); try { localStorage.setItem('branchId', id); } catch { /* ignore */ } };

  const path = hash.replace(/^#/, '');
  let page;
  if (path.startsWith('/students/')) page = <StudentDetail id={path.split('/')[2]} />;
  else if (path === '/admission') page = <Admission />;
  else if (path === '/collections') page = <Collections />;
  else if (path === '/setup') page = <Setup />;
  else page = <Students />;

  return (
    <BranchCtx.Provider value={{ branch, branches, reload }}>
      <header>
        <strong>Student Fee ও Due Ledger</strong>
        <label className="branchpick">
          Cashier-এর branch:&nbsp;
          <select value={branch?.id || ''} onChange={(e) => pick(e.target.value)}>
            <option value="">— branch বাছাই করুন —</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      </header>
      <nav>
        {NAV.map(([h, t]) => (
          <a key={h} href={h} className={path === h.slice(1) || (h === '#/students' && path.startsWith('/students')) ? 'active' : ''}>{t}</a>
        ))}
      </nav>
      <main>
        <ErrorBox error={err} />
        {!branch && path !== '/setup' && (
          <div className="msg warn">উপরের dropdown থেকে আপনার branch বাছাই করুন। Branch না থাকলে আগে “Setup” থেকে তৈরি করুন।</div>
        )}
        {page}
      </main>
    </BranchCtx.Provider>
  );
}
