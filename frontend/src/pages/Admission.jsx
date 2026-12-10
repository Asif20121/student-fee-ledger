import { useContext, useRef, useState } from 'react';
import { api } from '../api.js';
import { BranchCtx } from '../App.jsx';
import { Tilt, useToast } from '../components.jsx';
import { ErrorBox, Loading } from '../ui.jsx';
import { money, useLoad } from '../util.js';

// preview only (integer math, half-up). The server's numbers are the real ones.
function preview(total, pctStr) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(pctStr) || Number(pctStr) > 100) return null;
  const hundredths = Math.round(Number(pctStr) * 100);
  const discount = Math.floor((total * hundredths + 5000) / 10000);
  return { discount, payable: total - discount };
}

export default function Admission() {
  const { branch } = useContext(BranchCtx);
  const { data: programs, error, loading } = useLoad(() => api('/programs'), []);
  const [name, setName] = useState(''); const [mobile, setMobile] = useState('');
  const [programId, setProgramId] = useState(''); const [picked, setPicked] = useState([]);
  const [pct, setPct] = useState('0');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [result, setResult] = useState(null);
  const inflight = useRef(false);
  const { push } = useToast();

  const program = programs?.find((p) => p.id === programId);
  const total = (program?.courses || []).filter((c) => picked.includes(c.id)).reduce((s, c) => s + c.fee, 0);
  const pv = preview(total, pct);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const submit = async (e) => {
    e.preventDefault();
    if (inflight.current) return;
    setErr(''); setResult(null);
    if (!branch) return setErr('আগে উপরের dropdown থেকে branch বাছাই করুন।');
    if (!program) return setErr('Program বাছাই করুন।');
    if (picked.length === 0) return setErr('কমপক্ষে একটা course বাছাই করুন।');
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(pct) || Number(pct) > 100) return setErr('Discount ০ থেকে ১০০ এর মধ্যে হতে হবে, দশমিকের পর সর্বোচ্চ ২ ঘর।');
    inflight.current = true; setBusy(true);
    try {
      const s = await api('/students', {
        method: 'POST',
        body: { name, mobile, branchId: branch.id, programId, courseIds: picked, discountPercent: Number(pct) },
      });
      setResult(s); push('ok', `${s.name}-এর ভর্তি সম্পন্ন`); setName(''); setMobile(''); setPicked([]); setPct('0');
    } catch (e2) { setErr(e2.message); push('error', e2.message); } finally { inflight.current = false; setBusy(false); }
  };

  return (
    <>
      <div className="split">
      <section className="card">
        <h2>নতুন ভর্তি {branch && <span className="muted">· {branch.name}</span>}</h2>
        <Loading loading={loading} /><ErrorBox error={error} />
        <form onSubmit={submit}>
          <label>Student-এর নাম<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
          <label>মোবাইল<input value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="01XXXXXXXXX" inputMode="tel" autoComplete="tel" pattern="(?:\+?88)?01[3-9][0-9]{8}" title="বাংলাদেশ মোবাইল নম্বর দিন, উদাহরণ: 01712345678" required /></label>
          <label>Program
            <select value={programId} onChange={(e) => { setProgramId(e.target.value); setPicked([]); }} required>
              <option value="">— বাছাই করুন —</option>
              {programs?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {program && (
            <fieldset><legend>Course (একাধিক বাছাই করা যাবে)</legend>
              {program.courses.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} /> {c.name} — {money(c.fee)}
                </label>
              ))}
            </fieldset>
          )}
          <label>Discount %<input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" style={{ width: 100 }} /></label>
          {picked.length > 0 && (
            <p className="muted">মোট fee {money(total)}{pv && <> · discount ≈ {money(pv.discount)} · payable ≈ {money(pv.payable)}</>} (চূড়ান্ত হিসাব save করার পর দেখাবে)</p>
          )}
          <button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'সংরক্ষণ হচ্ছে…' : 'ভর্তি করুন'}</button>
        </form>
        <ErrorBox error={err} />
      </section>
      <aside className="sticky">
        <Tilt className="stat tone-violet summary3d" max={5}>
          <div className="stat-label">Fee সারসংক্ষেপ (আনুমানিক)</div>
          <ul className="sumlist">
            {(program?.courses || []).filter((c) => picked.includes(c.id)).map((c) => <li key={c.id}><span>{c.name}</span><b>{money(c.fee)}</b></li>)}
            {picked.length === 0 && <li className="muted">Course বাছাই করুন</li>}
          </ul>
          <div className="sumrow"><span>মোট fee</span><b>{money(total)}</b></div>
          <div className="sumrow"><span>Discount ({pct || 0}%)</span><b>− {money(pv ? pv.discount : 0)}</b></div>
          <div className="stat-value">{money(pv ? pv.payable : total)}</div>
          <div className="stat-sub">মোট payable · চূড়ান্ত হিসাব save-এর পর server দেখাবে</div>
        </Tilt>
      </aside>
      </div>

      {result && (
        <section className="card">
          <h2>✓ ভর্তি সম্পন্ন: {result.name}</h2>
          <p>{result.programName} · {result.mobile} · Discount {result.discountPercent}%</p>
          <table>
            <thead><tr><th>Course</th><th className="num">Fee</th><th className="num">Discount</th><th className="num">Payable</th></tr></thead>
            <tbody>
              {result.courses.map((c) => <tr key={c.courseId}><td>{c.name}</td><td className="num">{money(c.fee)}</td><td className="num">{money(c.discount)}</td><td className="num">{money(c.payable)}</td></tr>)}
              <tr className="total"><td>মোট</td><td className="num">{money(result.totalFee)}</td><td className="num">{money(result.discountAmount)}</td><td className="num">{money(result.totalPayable)}</td></tr>
            </tbody>
          </table>
          <p><a href={`#/students/${result.id}`}>Student-এর পাতায় যান (টাকা নিতে) →</a></p>
        </section>
      )}
    </>
  );
}
