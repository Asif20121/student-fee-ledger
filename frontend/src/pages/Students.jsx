import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox, Loading } from '../ui.jsx';
import { money, useLoad } from '../util.js';

export default function Students() {
  const [q, setQ] = useState(''); const [dq, setDq] = useState('');
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t); }, [q]);
  const { data, error, loading } = useLoad(() => api('/students?search=' + encodeURIComponent(dq)), [dq]);
  const sum = (k) => (data || []).reduce((s, r) => s + r[k], 0);
  return (
    <section className="card">
      <h2>Student তালিকা</h2>
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="নাম বা মোবাইল দিয়ে খুঁজুন…" />
      <Loading loading={loading} /><ErrorBox error={error} />
      {data && data.length === 0 && !loading && <p className="muted">কোনো student পাওয়া যায়নি।</p>}
      {data && data.length > 0 && (
        <div className="scroll"><table>
          <thead><tr><th>নাম</th><th>মোবাইল</th><th>Program</th><th className="num">মোট payable</th><th className="num">মোট জমা</th><th className="num">Due</th></tr></thead>
          <tbody>
            {data.map((s) => (
              <tr key={s.id}>
                <td><a href={`#/students/${s.id}`}>{s.name}</a></td><td>{s.mobile}</td><td>{s.programName}</td>
                <td className="num">{money(s.totalPayable)}</td><td className="num">{money(s.totalPaid)}</td>
                <td className={'num ' + (s.due > 0 ? 'due' : 'clear')}>{money(s.due)}</td>
              </tr>
            ))}
            <tr className="total"><td colSpan="3">মোট ({data.length} জন)</td><td className="num">{money(sum('totalPayable'))}</td><td className="num">{money(sum('totalPaid'))}</td><td className="num">{money(sum('due'))}</td></tr>
          </tbody>
        </table></div>
      )}
    </section>
  );
}
