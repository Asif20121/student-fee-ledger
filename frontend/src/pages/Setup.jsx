import { useContext, useState } from 'react';
import { api } from '../api.js';
import { BranchCtx } from '../App.jsx';
import { ErrorBox, Loading, OkBox } from '../ui.jsx';
import { money, useLoad } from '../util.js';

function BranchForm() {
  const { branches, reload } = useContext(BranchCtx);
  const [name, setName] = useState(''); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const submit = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setErr(''); setOk('');
    try { const b = await api('/branches', { method: 'POST', body: { name } }); setName(''); setOk(`“${b.name}” তৈরি হয়েছে (receipt prefix ${String(b.code).padStart(3, '0')})`); reload(); }
    catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <section className="card">
      <h2>Branch তৈরি</h2>
      <form onSubmit={submit} className="row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Branch-এর নাম" autoComplete="organization" required />
        <button disabled={busy}>{busy ? 'সংরক্ষণ হচ্ছে…' : 'তৈরি করুন'}</button>
      </form>
      <ErrorBox error={err} /><OkBox text={ok} />
      <ul>{branches.map((b) => <li key={b.id}>{b.name} <span className="muted">· receipt prefix {String(b.code).padStart(3, '0')}</span></li>)}</ul>
    </section>
  );
}

function ProgramForm({ onCreated }) {
  const [name, setName] = useState('');
  const [courses, setCourses] = useState([{ name: '', fee: '' }]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const upd = (i, k, v) => setCourses((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const submit = async (e) => {
    e.preventDefault(); if (busy) return;
    setErr(''); setOk('');
    if (courses.some((c) => !/^\d+$/.test(c.fee) || Number(c.fee) < 1)) return setErr('প্রতিটা course-এর fee পূর্ণ টাকায় (১ বা তার বেশি) দিন।');
    setBusy(true);
    try {
      const p = await api('/programs', { method: 'POST', body: { name, courses: courses.map((c) => ({ name: c.name, fee: Number(c.fee) })) } });
      setName(''); setCourses([{ name: '', fee: '' }]); setOk(`“${p.name}” program তৈরি হয়েছে`); onCreated();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <section className="card">
      <h2>Program তৈরি (course সহ)</h2>
      <form onSubmit={submit}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="যেমন: Web Development - Spring 2027 Batch" required />
        {courses.map((c, i) => (
          <div className="row" key={i}>
            <input value={c.name} onChange={(e) => upd(i, 'name', e.target.value)} placeholder="Course-এর নাম" required />
            <input value={c.fee} onChange={(e) => upd(i, 'fee', e.target.value)} placeholder="Fee (টাকা)" inputMode="numeric" required />
            {courses.length > 1 && <button type="button" onClick={() => setCourses(courses.filter((_, j) => j !== i))}>✕</button>}
          </div>
        ))}
        <div className="row">
          <button type="button" onClick={() => setCourses([...courses, { name: '', fee: '' }])}>+ Course যোগ করুন</button>
          <button disabled={busy}>{busy ? 'সংরক্ষণ হচ্ছে…' : 'Program তৈরি করুন'}</button>
        </div>
      </form>
      <ErrorBox error={err} /><OkBox text={ok} />
    </section>
  );
}

function CourseRow({ c, onSaved }) {
  const [fee, setFee] = useState(String(c.fee)); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const save = async () => {
    if (busy) return; setErr(''); setOk('');
    if (!/^\d+$/.test(fee) || Number(fee) < 1) return setErr('Fee পূর্ণ টাকায় (১ বা তার বেশি) দিন।');
    setBusy(true);
    try { await api(`/courses/${c.id}`, { method: 'PATCH', body: { fee: Number(fee) } }); setOk('সংরক্ষিত'); onSaved(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <tr>
      <td>{c.name}</td>
      <td><input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="numeric" style={{ width: 110 }} /> <span className="muted">(বর্তমান {money(c.fee)})</span></td>
      <td><button onClick={save} disabled={busy || String(c.fee) === fee}>Fee বদলান</button> {ok && <span className="okt">{ok}</span>} {err && <span className="errt">{err}</span>}</td>
    </tr>
  );
}

export default function Setup() {
  const { data, error, loading, reload } = useLoad(() => api('/programs'), []);
  return (
    <>
      <p className="muted">নোট: Fee বদলালে শুধু নতুন ভর্তির উপর প্রভাব পড়বে; আগে ভর্তি হওয়া student-দের হিসাব বদলায় না।</p>
      <BranchForm />
      <ProgramForm onCreated={reload} />
      <section className="card">
        <h2>Program ও বর্তমান fee</h2>
        <Loading loading={loading} /><ErrorBox error={error} />
        {data?.length === 0 && <p className="muted">এখনো কোনো program নেই।</p>}
        {data?.map((p) => (
          <div key={p.id}>
            <h3>{p.name}</h3>
            <table><thead><tr><th>Course</th><th>Fee</th><th></th></tr></thead>
              <tbody>{p.courses.map((c) => <CourseRow key={c.id + c.fee} c={c} onSaved={reload} />)}</tbody></table>
          </div>
        ))}
      </section>
    </>
  );
}
