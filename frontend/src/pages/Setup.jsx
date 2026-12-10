import { useContext, useState } from 'react';
import { api } from '../api.js';
import { BranchCtx } from '../App.jsx';
import { Modal, useToast } from '../components.jsx';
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

function Confirm({ title, text, confirmLabel, onCancel, onConfirm }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const go = async () => {
    if (busy) return; setBusy(true); setErr('');
    try { await onConfirm(); } catch (e) { setErr(e.message); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={busy ? () => {} : onCancel}>
      <p className="muted">{text}</p><ErrorBox error={err} />
      <div className="row end"><button type="button" onClick={onCancel} disabled={busy}>বাতিল</button>
        <button type="button" className="danger" onClick={go} disabled={busy}>{busy ? 'অপেক্ষা করুন…' : confirmLabel}</button></div>
    </Modal>
  );
}

function CourseRow({ c, canDelete, onSaved }) {
  const { push } = useToast();
  const [name, setName] = useState(c.name); const [fee, setFee] = useState(String(c.fee));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [del, setDel] = useState(false);
  const dirty = name.trim() !== c.name || fee !== String(c.fee);
  const save = async () => {
    if (busy) return; setErr('');
    if (!name.trim()) return setErr('Course-এর নাম দিন।');
    if (!/^\d+$/.test(fee) || Number(fee) < 1) return setErr('Fee পূর্ণ টাকায় (১ বা তার বেশি) দিন।');
    setBusy(true);
    try {
      const body = {};
      if (name.trim() !== c.name) body.name = name.trim();
      if (fee !== String(c.fee)) body.fee = Number(fee);
      await api(`/courses/${c.id}`, { method: 'PATCH', body });
      push('ok', 'Course হালনাগাদ হয়েছে'); onSaved();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    const r = await api(`/courses/${c.id}`, { method: 'DELETE' });
    push('ok', r.archived ? 'Course সরানো হয়েছে (ভর্তি হওয়া student থাকায় archive; আগের হিসাব অক্ষত)' : 'Course মুছে ফেলা হয়েছে');
    setDel(false); onSaved();
  };
  return (
    <tr>
      <td><input value={name} onChange={(e) => setName(e.target.value)} aria-label="Course-এর নাম" /></td>
      <td><input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="numeric" aria-label="Fee" style={{ width: 120 }} /><small className="muted">বর্তমান {money(c.fee)}</small></td>
      <td className="nowrap">
        <button onClick={save} disabled={busy || !dirty}>সংরক্ষণ</button>{' '}
        <button type="button" className="danger-ghost" disabled={!canDelete} title={canDelete ? '' : 'শেষ course মোছা যায় না'} onClick={() => setDel(true)}>মুছুন</button>
        {err && <div className="errt">{err}</div>}
        {del && <Confirm title={`“${c.name}” course সরাবেন?`} confirmLabel="হ্যাঁ, সরান" onCancel={() => setDel(false)} onConfirm={remove}
          text="এই course-এ কেউ ভর্তি না থাকলে পুরোপুরি মুছে যাবে। ভর্তি থাকলে শুধু নতুন ভর্তির তালিকা থেকে সরবে; আগের student-দের fee ও হিসাব বদলাবে না।" />}
      </td>
    </tr>
  );
}

function AddCourse({ programId, onSaved }) {
  const { push } = useToast();
  const [name, setName] = useState(''); const [fee, setFee] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const add = async (e) => {
    e.preventDefault(); if (busy) return; setErr('');
    if (!/^\d+$/.test(fee) || Number(fee) < 1) return setErr('Fee পূর্ণ টাকায় (১ বা তার বেশি) দিন।');
    setBusy(true);
    try { await api(`/programs/${programId}/courses`, { method: 'POST', body: { name, fee: Number(fee) } }); setName(''); setFee(''); push('ok', 'নতুন course যোগ হয়েছে'); onSaved(); }
    catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={add} className="row">
      <label>নতুন course<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Course-এর নাম" required /></label>
      <label>Fee<input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="numeric" placeholder="টাকা" required /></label>
      <button disabled={busy}>+ যোগ করুন</button>
      <div className="full"><ErrorBox error={err} /></div>
    </form>
  );
}

function ProgramBlock({ p, onSaved }) {
  const { push } = useToast();
  const [name, setName] = useState(p.name); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [del, setDel] = useState(false);
  const rename = async () => {
    if (busy) return; setBusy(true); setErr('');
    try { await api(`/programs/${p.id}`, { method: 'PATCH', body: { name } }); push('ok', 'Program-এর নাম বদলেছে'); onSaved(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    const r = await api(`/programs/${p.id}`, { method: 'DELETE' });
    push('ok', r.archived ? 'Program সরানো হয়েছে (ভর্তি হওয়া student থাকায় archive; আগের হিসাব অক্ষত)' : 'Program মুছে ফেলা হয়েছে');
    setDel(false); onSaved();
  };
  return (
    <div className="program-block">
      <div className="row">
        <label>Program-এর নাম<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <button onClick={rename} disabled={busy || !name.trim() || name.trim() === p.name}>নাম সংরক্ষণ</button>
        <button type="button" className="danger-ghost" onClick={() => setDel(true)}>Program মুছুন</button>
      </div>
      <ErrorBox error={err} />
      <div className="scroll"><table>
        <thead><tr><th>Course</th><th>Fee</th><th></th></tr></thead>
        <tbody>{p.courses.map((c) => <CourseRow key={c.id + c.name + c.fee} c={c} canDelete={p.courses.length > 1} onSaved={onSaved} />)}</tbody>
      </table></div>
      <AddCourse programId={p.id} onSaved={onSaved} />
      {del && <Confirm title={`“${p.name}” program মুছবেন?`} confirmLabel="হ্যাঁ, মুছুন" onCancel={() => setDel(false)} onConfirm={remove}
        text="এই program-এ কেউ ভর্তি না থাকলে program ও তার সব course মুছে যাবে। ভর্তি থাকলে শুধু নতুন ভর্তির তালিকা থেকে সরবে; আগের student ও payment-এর রেকর্ড অক্ষত থাকবে।" />}
    </div>
  );
}

export default function Setup() {
  const { data, error, loading, reload } = useLoad(() => api('/programs'), []);
  return (
    <>
      <p className="muted">নোট: Fee বা course বদলালে শুধু নতুন ভর্তির উপর প্রভাব পড়বে; আগে ভর্তি হওয়া student-দের হিসাব বদলায় না।</p>
      <BranchForm />
      <ProgramForm onCreated={reload} />
      <section className="card">
        <h2>Program ও course সম্পাদনা</h2>
        <Loading loading={loading && !data} /><ErrorBox error={error} />
        {data?.length === 0 && <div className="empty"><b>এখনো কোনো program নেই</b></div>}
        {data?.map((p) => <ProgramBlock key={p.id + p.name} p={p} onSaved={reload} />)}
      </section>
    </>
  );
}
