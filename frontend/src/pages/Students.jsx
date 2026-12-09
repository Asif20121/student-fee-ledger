import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox, Loading } from '../ui.jsx';
import { money, useLoad } from '../util.js';

export default function Students() {
  const [q, setQ] = useState(''); const [dq, setDq] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => setPage(1), [dq]);
  const { data, error, loading } = useLoad(() => api('/students?search=' + encodeURIComponent(dq)), [dq]);
  const sum = (k) => (data || []).reduce((s, r) => s + r[k], 0);
  const pageCount = data ? Math.max(1, Math.ceil(data.length / pageSize)) : 1;
  const visible = data?.slice((page - 1) * pageSize, page * pageSize) || [];
  return (
    <section className="card">
      <h2>Student তালিকা</h2>
      <label className="search-label">Student search
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="নাম বা মোবাইল দিয়ে খুঁজুন…" aria-label="নাম বা মোবাইল দিয়ে Student খুঁজুন" />
      </label>
      <Loading loading={loading} /><ErrorBox error={error} />
      {data && data.length === 0 && !loading && <p className="muted">কোনো student পাওয়া যায়নি।</p>}
      {data && data.length > 0 && (
        <div className="scroll"><table>
          <thead><tr><th>নাম</th><th>মোবাইল</th><th>Branch</th><th>Program</th><th className="num">মোট payable</th><th className="num">মোট জমা</th><th className="num">Due</th></tr></thead>
          <tbody>
            {visible.map((s) => (
              <tr key={s.id}>
                <td><a href={`#/students/${s.id}`}>{s.name}</a></td><td>{s.mobile}</td><td>{s.branchName}</td><td>{s.programName}</td>
                <td className="num">{money(s.totalPayable)}</td><td className="num">{money(s.totalPaid)}</td>
                <td className={'num ' + (s.due > 0 ? 'due' : 'clear')}>{money(s.due)}</td>
              </tr>
            ))}
            <tr className="total"><td colSpan="4">মোট ({data.length} জন)</td><td className="num">{money(sum('totalPayable'))}</td><td className="num">{money(sum('totalPaid'))}</td><td className="num">{money(sum('due'))}</td></tr>
          </tbody>
        </table></div>
      )}
      {data && data.length > pageSize && (
        <div className="pagination" aria-label="Student list pages">
          <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>আগের</button>
          <span>পৃষ্ঠা {page} / {pageCount}</span>
          <button type="button" onClick={() => setPage((p) => Math.min(pageCount, p + 1))} disabled={page === pageCount}>পরের</button>
        </div>
      )}
    </section>
  );
}
