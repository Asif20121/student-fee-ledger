import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { api } from '../api.js';
import { Avatar, Badge, SkeletonCard } from '../components.jsx';
import { ErrorBox } from '../ui.jsx';
import { dueStatus, money, normStudents, useLoad } from '../util.js';

const SIZE = 15;

export default function Students() {
  const [q, setQ] = useState(''); const [dq, setDq] = useState(''); const [page, setPage] = useState(1);
  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const { data: raw, error, loading, reload } = useLoad(
    () => api(`/students?search=${encodeURIComponent(dq)}&page=${page}&pageSize=${SIZE}`).then(normStudents), [dq, page]);
  const pages = raw ? Math.max(1, Math.ceil(raw.total / SIZE)) : 1;
  // an old backend returns everything at once: page client-side so the UI works with both
  const items = raw ? (raw.items.length > SIZE && raw.page === 1 ? raw.items.slice((page - 1) * SIZE, page * SIZE) : raw.items) : [];

  return (
    <section className="card">
      <div className="toolbar">
        <div className="searchbox"><Search size={16} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="নাম বা মোবাইল দিয়ে খুঁজুন…" aria-label="Student খুঁজুন" /></div>
        {raw && <span className="muted">{raw.total} জন · মোট due <b className="due">{money(raw.totalDue)}</b></span>}
      </div>
      <ErrorBox error={error} />
      {error && <button onClick={reload}>আবার চেষ্টা করুন</button>}
      {loading && !raw && <SkeletonCard lines={6} />}
      {raw && raw.total === 0 && !loading && <div className="empty"><b>কোনো student পাওয়া যায়নি</b><span className="muted">{dq ? 'অন্য নাম/নম্বর দিয়ে চেষ্টা করুন।' : '“ভর্তি” থেকে প্রথম student যোগ করুন।'}</span></div>}
      {raw && items.length > 0 && (
        <>
          <div className="scroll"><table className="rows">
            <thead><tr><th>Student</th><th>Program</th><th>Branch</th><th className="num">Payable</th><th className="num">জমা</th><th className="num">Due</th><th>অবস্থা</th></tr></thead>
            <tbody>
              {items.map((s) => {
                const [k, label] = dueStatus(s);
                return (
                  <tr key={s.id}>
                    <td><a className="who-cell" href={`#/students/${s.id}`}><Avatar name={s.name} /><span><b>{s.name}</b><small className="muted">{s.mobile}</small></span></a></td>
                    <td>{s.programName}</td><td>{s.branchName}</td>
                    <td className="num">{money(s.totalPayable)}</td><td className="num">{money(s.totalPaid)}</td>
                    <td className={'num ' + (s.due > 0 ? 'due' : 'clear')}>{money(s.due)}</td>
                    <td><Badge kind={k}>{label}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          <nav className="pager" aria-label="পাতা">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="আগের পাতা"><ChevronLeft size={16} /></button>
            <span>পাতা {page} / {pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="পরের পাতা"><ChevronRight size={16} /></button>
          </nav>
        </>
      )}
    </section>
  );
}
