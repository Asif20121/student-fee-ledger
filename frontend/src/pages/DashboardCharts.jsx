import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const fmt = (n) => '৳ ' + Number(n).toLocaleString('en-IN');
const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const tick = { fill: 'var(--muted)', fontSize: 12 };
const tip = { contentStyle: { background: 'var(--panel-solid)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)' }, formatter: (v) => fmt(v) };

export default function Charts({ trend, branches }) {
  const summary = trend.map((t) => `${t.date}: নিট ${t.net} টাকা`).join('; ');
  return (
    <>
      <section className="card">
        <h2>গত ৭ দিনের collection (সব branch)</h2>
        <div role="img" aria-label={`গত ৭ দিনের collection। ${summary}`} style={{ height: 270 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="gNet" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.55} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={false} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => (v >= 1000 ? v / 1000 + 'k' : v)} />
              <Tooltip {...tip} />
              <Legend />
              <Area type="monotone" dataKey="net" name="নিট collection" strokeWidth={2.5} stroke="var(--accent)" fill="url(#gNet)" isAnimationActive={!reduce} />
              <Area type="monotone" dataKey="reversals" name="Reversal" strokeWidth={2} stroke="var(--bad)" fill="none" isAnimationActive={!reduce} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="card">
        <h2>Branch-wise: ৭ দিনের নিট collection ও বর্তমান due</h2>
        <div role="img" aria-label={`Branch অনুযায়ী: ${branches.map((b) => `${b.name} collection ${b.week} due ${b.due}`).join('; ')}`} style={{ height: 270 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={branches} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="name" tick={tick} tickLine={false} axisLine={false} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => (v >= 1000 ? v / 1000 + 'k' : v)} />
              <Tooltip {...tip} />
              <Legend />
              <Bar dataKey="week" name="৭ দিনের নিট" radius={[6, 6, 0, 0]} fill="var(--accent2)" isAnimationActive={!reduce} />
              <Bar dataKey="due" name="Due" radius={[6, 6, 0, 0]} fill="var(--violet)" isAnimationActive={!reduce} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </>
  );
}
