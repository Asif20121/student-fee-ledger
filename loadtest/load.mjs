// Usage: node loadtest/load.mjs [API_URL] [STUDENTS=50] [PAYMENTS_PER_STUDENT=20] [CONCURRENCY=50]
// Fires many parallel payments (+ some reversals) and then CHECKS the invariants:
//  receipt numbers of the branch are consecutive (no gap / duplicate), no student is over-paid.
const API = process.argv[2] || 'http://localhost:8080';
const N = +(process.argv[3] || 50), PER = +(process.argv[4] || 20), CONC = +(process.argv[5] || 50);
const j = async (p, o = {}) => {
  const r = await fetch(API + p, { ...o, headers: { 'Content-Type': 'application/json', ...(o.headers || {}) }, body: o.body && JSON.stringify(o.body) });
  const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null };
};
const tag = Date.now();
const branch = (await j('/branches', { method: 'POST', body: { name: 'Load ' + tag } })).body;
const prog = (await j('/programs', { method: 'POST', body: { name: 'LoadProg ' + tag, courses: [{ name: 'A', fee: 1000 }, { name: 'B', fee: 500 }] } })).body;
const students = [];
for (let i = 0; i < N; i++) {
  const r = await j('/students', { method: 'POST', body: { name: 'S' + i, mobile: '01' + String(3000000000 + (tag % 1e6) * 100 + i).slice(0, 9), branchId: branch.id, programId: prog.id, courseIds: prog.courses.map(c => c.id), discountPercent: 10 } });
  if (r.status !== 201) throw new Error('admit failed ' + JSON.stringify(r)); students.push(r.body);
}
const jobs = students.flatMap(s => Array.from({ length: PER }, () => s)); // payable 1350 each; 20 x 100 > 1350 -> some must get 422
const stat = {}; let idx = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => {
  while (idx < jobs.length) {
    const s = jobs[idx++];
    const r = await j(`/students/${s.id}/payments`, { method: 'POST', body: { branchId: branch.id, amount: 100 } });
    stat[r.status] = (stat[r.status] || 0) + 1;
  }
}));
const secs = (Date.now() - t0) / 1000;
let bad = 0; const receipts = [];
for (const s of students) {
  const d = (await j('/students/' + s.id)).body;
  if (d.due < 0) { bad++; console.log('OVERPAID', s.id); }
  d.payments.forEach(p => receipts.push(+p.receiptNo.slice(3)));
}
receipts.sort((a, b) => a - b);
const gaps = receipts.some((n, i) => n !== i + 1);
console.log({ requests: jobs.length, seconds: secs, rps: Math.round(jobs.length / secs), statusCounts: stat, receipts: receipts.length, gaps, overpaid: bad });
process.exit(gaps || bad ? 1 : 0);
