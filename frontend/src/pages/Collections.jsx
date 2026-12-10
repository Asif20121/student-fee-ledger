import { useContext, useState } from 'react';
import { api } from '../api.js';
import { BranchCtx } from '../App.jsx';
import { Tilt } from '../components.jsx';
import { ErrorBox, Loading } from '../ui.jsx';
import { fmtDhaka, money, todayDhaka, useLoad } from '../util.js';

function DueReport({ branch }) {
  const { data, error, loading } = useLoad(() => api(`/branches/${branch.id}/due-report`), [branch.id]);
  return (
    <section className="card">
      <h2>Branch-এর due report (program অনুযায়ী) — {branch.name}</h2>
      <Loading loading={loading} /><ErrorBox error={error} />
      {data && (
        <table>
          <thead><tr><th>Program</th><th className="num">Student</th><th className="num">Payable</th><th className="num">জমা</th><th className="num">Due</th></tr></thead>
          <tbody>
            {data.programs.map((p) => <tr key={p.programId}><td>{p.programName}</td><td className="num">{p.studentCount}</td><td className="num">{money(p.totalPayable)}</td><td className="num">{money(p.totalPaid)}</td><td className="num">{money(p.due)}</td></tr>)}
            <tr className="total"><td>মোট</td><td className="num">{data.studentCount}</td><td className="num">{money(data.totalPayable)}</td><td className="num">{money(data.totalPaid)}</td><td className="num">{money(data.totalDue)}</td></tr>
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function Collections() {
  const { branch } = useContext(BranchCtx);
  const [date, setDate] = useState(todayDhaka());
  const { data, error, loading, reload } = useLoad(
    () => (branch && date ? api(`/branches/${branch.id}/collections?date=${date}`) : Promise.resolve(null)),
    [branch?.id, date],
  );
  return (
    <>
      <section className="card">
        <h2>দৈনিক collection {branch && <span className="muted">· {branch.name}</span>}</h2>
        <div className="row">
          <label>তারিখ (বাংলাদেশ সময়ের দিন)<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <button type="button" onClick={reload}>Refresh</button>
        </div>
        <Loading loading={loading} /><ErrorBox error={error} />
        {!branch && <p className="muted">Branch বাছাই করুন।</p>}
        {data && (
          <>
            <div className="grid3">
              <Tilt className="stat tone-green"><div className="stat-label">Payment ({data.paymentCount}টি)</div><div className="stat-value">{money(data.totalPayments)}</div></Tilt>
              <Tilt className="stat tone-red"><div className="stat-label">Reversal ({data.reversalCount}টি)</div><div className="stat-value">− {money(data.totalReversals)}</div></Tilt>
              <Tilt className="stat tone-blue"><div className="stat-label">নিট ক্যাশ</div><div className="stat-value">{money(data.net)}</div></Tilt>
            </div>
            <h3>Payment</h3>
            {data.payments.length === 0 ? <p className="muted">এই দিনে কোনো payment নেই।</p> : (
              <div className="scroll"><table><thead><tr><th>Receipt</th><th>Student</th><th>মোবাইল</th><th>সময়</th><th className="num">অঙ্ক</th></tr></thead>
                <tbody>{data.payments.map((p) => <tr key={p.id}><td>{p.receiptNo}</td><td>{p.studentName}</td><td>{p.mobile}</td><td>{fmtDhaka(p.receivedAt)}</td><td className="num">{money(p.amount)}</td></tr>)}</tbody></table></div>
            )}
            <h3>Reversal (এই দিনে করা)</h3>
            {data.reversals.length === 0 ? <p className="muted">এই দিনে কোনো reversal নেই।</p> : (
              <div className="scroll"><table><thead><tr><th>Receipt</th><th>Student</th><th>সময়</th><th>কারণ</th><th className="num">অঙ্ক</th></tr></thead>
                <tbody>{data.reversals.map((r) => <tr key={r.paymentId}><td>{r.receiptNo}</td><td>{r.studentName}</td><td>{fmtDhaka(r.reversedAt)}</td><td>{r.reason}</td><td className="num">−{money(r.amount)}</td></tr>)}</tbody></table></div>
            )}
          </>
        )}
      </section>
      {branch && <DueReport branch={branch} />}
    </>
  );
}
