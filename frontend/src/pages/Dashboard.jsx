import { lazy, Suspense, useContext } from 'react';
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarCheck, Users, Wallet } from 'lucide-react';
import { api } from '../api.js';
import { BranchCtx } from '../App.jsx';
import { SkeletonCard, StatCard, Progress } from '../components.jsx';
import { ErrorBox } from '../ui.jsx';
import { fmtDhaka, lastDays, money, normStudents, useLoad } from '../util.js';

const Charts = lazy(() => import('./DashboardCharts.jsx')); // recharts only loads when the dashboard opens

async function loadDashboard(branches) {
  const days = lastDays(7);
  const [stu, per] = await Promise.all([
    api('/students?pageSize=1').then(normStudents),
    Promise.all(branches.map(async (b) => {
      const [due, ...cols] = await Promise.all([
        api(`/branches/${b.id}/due-report`),
        ...days.map((d) => api(`/branches/${b.id}/collections?date=${d}`)),
      ]);
      return { b, due, cols };
    })),
  ]);
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  const trend = days.map((d, i) => ({
    date: d, label: d.slice(5),
    payments: sum(per, (p) => p.cols[i].totalPayments),
    reversals: sum(per, (p) => p.cols[i].totalReversals),
    net: sum(per, (p) => p.cols[i].net),
  }));
  const branchRows = per.map((p) => ({
    name: p.b.name, today: p.cols[6].net, week: sum(p.cols, (c) => c.net),
    due: p.due.totalDue, students: p.due.studentCount,
  }));
  const programs = {};
  per.forEach((p) => p.due.programs.forEach((r) => { programs[r.programName] = (programs[r.programName] || 0) + r.due; }));
  const activity = per.flatMap((p) => p.cols.flatMap((c) => [
    ...c.payments.map((x) => ({ type: 'payment', at: x.receivedAt, receiptNo: x.receiptNo, who: x.studentName, amount: x.amount, branch: p.b.name })),
    ...c.reversals.map((x) => ({ type: 'reversal', at: x.reversedAt, receiptNo: x.receiptNo, who: x.studentName, amount: x.amount, branch: p.b.name })),
  ])).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  return {
    stu, trend, branchRows, activity,
    programDue: Object.entries(programs).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]),
    today: trend[6],
  };
}

export default function Dashboard() {
  const { branches } = useContext(BranchCtx);
  const key = branches.map((b) => b.id).join(',');
  const { data, error, loading, reload } = useLoad(() => loadDashboard(branches), [key]);

  if (error) return <><ErrorBox error={error} /><button onClick={reload}>আবার চেষ্টা করুন</button></>;
  if (!data) return <div className="grid4"><SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>;
  const { stu, trend, branchRows, activity, programDue, today } = data;
  return (
    <>
      <div className="grid4">
        <StatCard label="মোট Student" value={stu.total} icon={Users} tone="blue" sub="ভর্তি হওয়া সবাই" />
        <StatCard label="মোট collection (নিট)" value={stu.totalPaid} format={money} icon={Wallet} tone="green" sub="reverse বাদে" />
        <StatCard label="মোট Due" value={stu.totalDue} format={money} icon={Banknote} tone="violet" sub={`মোট payable ${money(stu.totalPayable)}`} />
        <StatCard label="আজকের collection" value={today.net} format={money} icon={CalendarCheck} tone="cyan" sub={`payment ${money(today.payments)} · reversal ${money(today.reversals)}`} />
      </div>

      <div className="grid2">
        <section className="card">
          <h2>Fee আদায়ের অবস্থা</h2>
          <Progress value={stu.totalPaid} max={stu.totalPayable} label="মোট payable-এর কত অংশ আদায় হয়েছে" />
          <p className="muted">{money(stu.totalPaid)} / {money(stu.totalPayable)} আদায় হয়েছে</p>
          <h3>Program অনুযায়ী Due</h3>
          {programDue.length === 0 ? <p className="muted">কোনো due নেই।</p> : (
            <ul className="bars">
              {programDue.map(([name, v]) => (
                <li key={name}><span>{name}</span><span className="bar"><i style={{ width: `${(v / programDue[0][1]) * 100}%` }} /></span><b>{money(v)}</b></li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <h2>সাম্প্রতিক কার্যক্রম</h2>
          {activity.length === 0 ? <p className="muted">গত ৭ দিনে কোনো payment/reversal নেই।</p> : (
            <ul className="timeline">
              {activity.map((a, i) => (
                <li key={i} className={a.type}>
                  <span className="dot" aria-hidden="true">{a.type === 'payment' ? <ArrowUpRight size={14} /> : <ArrowDownLeft size={14} />}</span>
                  <div><b>{a.who}</b> · {a.type === 'payment' ? 'payment' : 'reversal'} <span className="muted">#{a.receiptNo} · {a.branch}</span><br /><span className="muted">{fmtDhaka(a.at)}</span></div>
                  <b className={a.type === 'payment' ? 'clear' : 'due'}>{a.type === 'payment' ? '+' : '−'}{money(a.amount)}</b>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {branchRows.length > 0 && (
        <section className="card">
          <h2>Branch-wise সারসংক্ষেপ</h2>
          <div className="scroll"><table>
            <thead><tr><th>Branch</th><th className="num">Student</th><th className="num">আজকের নিট</th><th className="num">৭ দিনের নিট</th><th className="num">Due</th></tr></thead>
            <tbody>{branchRows.map((b) => <tr key={b.name}><td>{b.name}</td><td className="num">{b.students}</td><td className="num">{money(b.today)}</td><td className="num">{money(b.week)}</td><td className="num">{money(b.due)}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}

      <Suspense fallback={<SkeletonCard lines={5} />}>
        <Charts trend={trend} branches={branchRows} />
      </Suspense>
      <p className="muted small">সব সংখ্যা সরাসরি API থেকে; “আজ” ও দিনের সীমা বাংলাদেশ সময় (UTC+6) অনুযায়ী। {loading && 'হালনাগাদ হচ্ছে…'}</p>
    </>
  );
}
