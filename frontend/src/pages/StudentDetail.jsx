import { useContext, useRef, useState } from 'react';
import { api } from '../api.js';
import { BranchCtx } from '../App.jsx';
import { ErrorBox, Loading, OkBox } from '../ui.jsx';
import { dhakaInputToIso, fmtDhaka, money, useLoad, uuid } from '../util.js';

function PayForm({ student, onDone }) {
  const { branch } = useContext(BranchCtx);
  const [amount, setAmount] = useState(''); const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const key = useRef(uuid());        // same key for retries of the same attempt -> server never double-records
  const inflight = useRef(false);    // blocks a second click before React even re-renders

  const submit = async (e) => {
    e.preventDefault();
    if (inflight.current) return;
    setErr(''); setOk('');
    if (!branch) return setErr('আগে উপরের dropdown থেকে branch বাছাই করুন।');
    if (!/^\d+$/.test(amount) || Number(amount) < 1) return setErr('টাকার অঙ্ক ১ বা তার বেশি পূর্ণ সংখ্যা হতে হবে।');
    if (Number(amount) > student.due) return setErr(`Due আছে ${money(student.due)}। এর বেশি নেওয়া যাবে না।`);
    inflight.current = true; setBusy(true);
    try {
      const p = await api(`/students/${student.id}/payments`, {
        method: 'POST', headers: { 'Idempotency-Key': key.current },
        body: { branchId: branch.id, amount: Number(amount), receivedAt: dhakaInputToIso(when) },
      });
      key.current = uuid(); setAmount(''); setWhen('');
      setOk(`${money(p.amount)} নেওয়া হয়েছে। Receipt নম্বর: ${p.receiptNo}`);
      await onDone();
    } catch (e2) { setErr(e2.message); } finally { inflight.current = false; setBusy(false); }
  };

  if (student.due === 0) return <p className="okt">✓ কোনো due নেই।</p>;
  return (
    <form onSubmit={submit} className="row">
      <label>অঙ্ক (টাকা)<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" placeholder={`সর্বোচ্চ ${student.due}`} required /></label>
      <label>টাকা নেওয়ার সময় (ঐচ্ছিক, বাংলাদেশ সময়)<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
      <button disabled={busy} aria-busy={busy}>{busy ? 'অপেক্ষা করুন…' : 'টাকা নাও'}</button>
      <div style={{ flexBasis: '100%' }}><ErrorBox error={err} /><OkBox text={ok} /></div>
    </form>
  );
}

function ReverseBox({ payment, onClose, onDone }) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const inflight = useRef(false);
  const submit = async (e) => {
    e.preventDefault();
    if (inflight.current) return;
    if (!reason.trim()) return setErr('Reverse করার কারণ লিখুন।');
    inflight.current = true; setBusy(true); setErr('');
    try { await api(`/payments/${payment.id}/reversal`, { method: 'POST', body: { reason } }); await onDone(); onClose(); }
    catch (e2) {
      setErr(e2.message);
      if (e2.status === 409) onDone(); // already reversed elsewhere -> refresh the list
    } finally { inflight.current = false; setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="card inner">
      <strong>Receipt {payment.receiptNo} ({money(payment.amount)}) reverse করবেন?</strong>
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="কারণ (বাধ্যতামূলক)" rows={2} required />
      <div className="row"><button disabled={busy}>{busy ? 'অপেক্ষা করুন…' : 'নিশ্চিত, Reverse করুন'}</button><button type="button" onClick={onClose} disabled={busy}>বাতিল</button></div>
      <ErrorBox error={err} />
    </form>
  );
}

export default function StudentDetail({ id }) {
  const { data: s, error, loading, reload } = useLoad(() => api(`/students/${id}`), [id]);
  const [revFor, setRevFor] = useState(null);
  const [printFor, setPrintFor] = useState(null);
  if (error) return <><ErrorBox error={error} /><button onClick={reload}>আবার চেষ্টা করুন</button> <a href="#/students">← তালিকা</a></>;
  if (!s) return <Loading loading={loading} />;
  return (
    <>
      <p><a href="#/students">← Student তালিকা</a></p>
      <section className="card">
        <h2>{s.name} <span className="muted">· {s.mobile}</span></h2>
        <p>{s.programName} · ভর্তি: {s.branchName} · {fmtDhaka(s.createdAt)}</p>
        <table>
          <thead><tr><th>Course</th><th className="num">Fee</th><th className="num">Discount</th><th className="num">Payable</th></tr></thead>
          <tbody>
            {s.courses.map((c) => <tr key={c.courseId}><td>{c.name}</td><td className="num">{money(c.fee)}</td><td className="num">{money(c.discount)}</td><td className="num">{money(c.payable)}</td></tr>)}
            <tr className="total"><td>মোট ({s.discountPercent}% discount)</td><td className="num">{money(s.totalFee)}</td><td className="num">{money(s.discountAmount)}</td><td className="num">{money(s.totalPayable)}</td></tr>
          </tbody>
        </table>
        <p className="summary">মোট জমা <b>{money(s.totalPaid)}</b> · Due <b className={s.due > 0 ? 'due' : 'clear'}>{money(s.due)}</b></p>
      </section>

      <section className="card">
        <h2>টাকা নাও</h2>
        <PayForm student={s} onDone={reload} />
      </section>

      <section className="card">
        <h2>Payment ও Reversal</h2>
        {s.payments.length === 0 && <p className="muted">এখনো কোনো payment নেই।</p>}
        {revFor && <ReverseBox payment={revFor} onClose={() => setRevFor(null)} onDone={reload} />}
        {s.payments.length > 0 && (
          <div className="scroll"><table>
            <thead><tr><th>Receipt</th><th>Branch</th><th className="num">অঙ্ক</th><th>টাকা নেওয়ার সময়</th><th>অবস্থা</th><th></th></tr></thead>
            <tbody>
              {s.payments.map((p) => (
                <tr key={p.id} className={p.reversedAt ? 'reversed' : ''}>
                  <td>
                    <span className="receipt-no">{p.receiptNo}</span>
                    {!p.reversedAt && <button type="button" className="print-button" onClick={() => setPrintFor(p)}>প্রিন্ট</button>}
                  </td><td>{p.branchName}</td><td className="num">{money(p.amount)}</td><td>{fmtDhaka(p.receivedAt)}</td>
                  <td>{p.reversedAt ? <>Reversed · {fmtDhaka(p.reversedAt)}<br /><span className="muted">কারণ: {p.reversalReason}</span></> : 'সক্রিয়'}</td>
                  <td>{!p.reversedAt && <button onClick={() => setRevFor(p)}>Reverse</button>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {printFor && (
        <section className="card print-receipt" aria-label="Printable payment receipt">
          <h2>Student Fee Receipt</h2>
          <p><strong>Receipt:</strong> {printFor.receiptNo}</p>
          <p><strong>Student:</strong> {s.name}</p>
          <p><strong>Mobile:</strong> {s.mobile}</p>
          <p><strong>Branch:</strong> {printFor.branchName}</p>
          <p className="receipt-amount"><strong>Amount:</strong> {money(printFor.amount)}</p>
          <p><strong>Payment time:</strong> {fmtDhaka(printFor.receivedAt)}</p>
          <div className="row no-print">
            <button type="button" onClick={() => window.print()}>প্রিন্ট করুন</button>
            <button type="button" onClick={() => setPrintFor(null)}>বন্ধ করুন</button>
          </div>
        </section>
      )}
    </>
  );
}
