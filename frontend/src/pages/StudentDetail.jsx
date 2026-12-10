import { useContext, useRef, useState } from 'react';
import { ArrowLeft, Printer, RotateCcw } from 'lucide-react';
import { api } from '../api.js';
import { BranchCtx } from '../App.jsx';
import { Avatar, Badge, Modal, Progress, SkeletonCard, Tilt, useToast } from '../components.jsx';
import { ErrorBox } from '../ui.jsx';
import { dhakaInputToIso, dueStatus, fmtDhaka, money, useLoad, uuid } from '../util.js';

function PayForm({ student, onDone, onReceipt }) {
  const { branch } = useContext(BranchCtx);
  const { push } = useToast();
  const [amount, setAmount] = useState(''); const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const key = useRef(uuid());        // same key for retries of the same attempt -> server never double-records
  const inflight = useRef(false);    // blocks a second click before React even re-renders

  const submit = async (e) => {
    e.preventDefault();
    if (inflight.current) return;
    setErr('');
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
      onReceipt({ receiptNo: p.receiptNo, amount: p.amount, receivedAt: p.receivedAt, branchName: branch.name });
      push('ok', `${money(p.amount)} নেওয়া হয়েছে · Receipt ${p.receiptNo}`);
      await onDone();
    } catch (e2) { setErr(e2.message); push('error', e2.message); } finally { inflight.current = false; setBusy(false); }
  };

  if (student.due === 0) return <p className="clear">✓ কোনো due নেই।</p>;
  return (
    <form onSubmit={submit} className="row">
      <label>অঙ্ক (টাকা)<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" placeholder={`সর্বোচ্চ ${student.due}`} required /></label>
      <label>টাকা নেওয়ার সময় (ঐচ্ছিক, বাংলাদেশ সময়)<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
      <button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'অপেক্ষা করুন…' : 'টাকা নাও'}</button>
      <div className="full"><ErrorBox error={err} /></div>
    </form>
  );
}

function ReverseModal({ payment, onClose, onDone }) {
  const { push } = useToast();
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const inflight = useRef(false);
  const submit = async (e) => {
    e.preventDefault();
    if (inflight.current) return;
    if (!reason.trim()) return setErr('Reverse করার কারণ লিখুন।');
    inflight.current = true; setBusy(true); setErr('');
    try {
      await api(`/payments/${payment.id}/reversal`, { method: 'POST', body: { reason } });
      push('ok', `Receipt ${payment.receiptNo} reverse হয়েছে`);
      await onDone(); onClose();
    } catch (e2) {
      setErr(e2.message);
      if (e2.status === 409) onDone(); // already reversed elsewhere -> refresh the list
    } finally { inflight.current = false; setBusy(false); }
  };
  return (
    <Modal title={`Receipt ${payment.receiptNo} (${money(payment.amount)}) reverse করবেন?`} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="muted">Payment মুছে যায় না; আলাদা reversal রেকর্ড হয় এবং আজকের তারিখের report-এ গোনা হয়। এটা আর ফেরানো যাবে না।</p>
        <textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="কারণ (বাধ্যতামূলক)" rows={3} required aria-label="Reverse করার কারণ" />
        <ErrorBox error={err} />
        <div className="row end">
          <button type="button" onClick={onClose} disabled={busy}>বাতিল</button>
          <button className="danger" disabled={busy}>{busy ? 'অপেক্ষা করুন…' : 'নিশ্চিত, Reverse করুন'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function StudentDetail({ id }) {
  const { data: s, error, loading, reload } = useLoad(() => api(`/students/${id}`), [id]);
  const [revFor, setRevFor] = useState(null);
  const [receipt, setReceipt] = useState(null);   // last successful payment, shown big
  const [print, setPrint] = useState(null);       // receipt being printed

  const doPrint = (r) => { setPrint(r); setTimeout(() => window.print(), 60); };
  if (error) return <><ErrorBox error={error} /><button onClick={reload}>আবার চেষ্টা করুন</button> <a href="#/students">← তালিকা</a></>;
  if (!s) return loading ? <SkeletonCard lines={5} /> : null;
  const [k, label] = dueStatus(s);

  return (
    <>
      <p><a className="back" href="#/students"><ArrowLeft size={15} /> Student তালিকা</a></p>
      <section className="card profile-head">
        <Avatar name={s.name} />
        <div><h2>{s.name}</h2><p className="muted">{s.mobile} · {s.programName}<br />ভর্তি: {s.branchName} · {fmtDhaka(s.createdAt)}</p></div>
        <Badge kind={k}>{label}</Badge>
      </section>

      <div className="grid3">
        <Tilt className="stat tone-blue"><div className="stat-label">মোট payable ({s.discountPercent}% discount)</div><div className="stat-value">{money(s.totalPayable)}</div><div className="stat-sub">fee {money(s.totalFee)} − discount {money(s.discountAmount)}</div></Tilt>
        <Tilt className="stat tone-green"><div className="stat-label">মোট জমা</div><div className="stat-value">{money(s.totalPaid)}</div><div className="stat-sub"><Progress value={s.totalPaid} max={s.totalPayable} label="পরিশোধের অগ্রগতি" /></div></Tilt>
        <Tilt className={'stat ' + (s.due > 0 ? 'tone-red' : 'tone-cyan')}><div className="stat-label">Due</div><div className="stat-value big">{money(s.due)}</div><div className="stat-sub">{s.due > 0 ? 'এখনো বাকি' : 'সম্পূর্ণ পরিশোধিত'}</div></Tilt>
      </div>

      <section className="card">
        <h2>Course-wise হিসাব</h2>
        <div className="scroll"><table>
          <thead><tr><th>Course</th><th className="num">Fee</th><th className="num">Discount</th><th className="num">Payable</th></tr></thead>
          <tbody>
            {s.courses.map((c) => <tr key={c.courseId}><td>{c.name}</td><td className="num">{money(c.fee)}</td><td className="num">{money(c.discount)}</td><td className="num">{money(c.payable)}</td></tr>)}
            <tr className="total"><td>মোট</td><td className="num">{money(s.totalFee)}</td><td className="num">{money(s.discountAmount)}</td><td className="num">{money(s.totalPayable)}</td></tr>
          </tbody>
        </table></div>
      </section>

      <section className="card">
        <h2>টাকা নাও</h2>
        {receipt && (
          <div className="receipt-pop" role="status">
            <div><span className="muted">Receipt নম্বর</span><div className="receipt-no">{receipt.receiptNo}</div><span>{money(receipt.amount)} · {receipt.branchName}</span></div>
            <button type="button" onClick={() => doPrint({ ...receipt, student: s })}><Printer size={16} /> Print</button>
          </div>
        )}
        <PayForm student={s} onDone={reload} onReceipt={setReceipt} />
      </section>

      <section className="card">
        <h2>Payment ও Reversal ইতিহাস</h2>
        {s.payments.length === 0 && <div className="empty"><b>এখনো কোনো payment নেই</b></div>}
        <ul className="timeline">
          {s.payments.map((p) => (
            <li key={p.id} className={p.reversedAt ? 'reversal' : 'payment'}>
              <span className="dot" aria-hidden="true" />
              <div>
                <b>#{p.receiptNo}</b> · {p.branchName} · <span className="muted">{fmtDhaka(p.receivedAt)}</span>
                {p.reversedAt && <><br /><span className="due">Reversed {fmtDhaka(p.reversedAt)}</span> <span className="muted">— কারণ: {p.reversalReason}</span></>}
              </div>
              <div className="tl-actions">
                <b className={p.reversedAt ? 'struck' : ''}>{money(p.amount)}</b>
                <button type="button" onClick={() => doPrint({ receiptNo: p.receiptNo, amount: p.amount, receivedAt: p.receivedAt, branchName: p.branchName, student: s })} aria-label={`Receipt ${p.receiptNo} print`}><Printer size={14} /></button>
                {!p.reversedAt && <button type="button" className="danger-ghost" onClick={() => setRevFor(p)}><RotateCcw size={14} /> Reverse</button>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {revFor && <ReverseModal payment={revFor} onClose={() => setRevFor(null)} onDone={reload} />}

      {print && (
        <div className="print-sheet">
          <h2>Payment Receipt</h2>
          <p><b>Receipt No:</b> {print.receiptNo}</p>
          <p><b>Student:</b> {print.student.name} ({print.student.mobile})</p>
          <p><b>Program:</b> {print.student.programName}</p>
          <p><b>Branch:</b> {print.branchName}</p>
          <p><b>Amount:</b> {money(print.amount)}</p>
          <p><b>Received:</b> {fmtDhaka(print.receivedAt)} (Bangladesh time)</p>
        </div>
      )}
    </>
  );
}
