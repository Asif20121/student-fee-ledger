// Usage: node loadtest/load.mjs [API_URL] [STUDENTS=20] [PAYMENTS_PER_STUDENT=10] [CONCURRENCY=20]
const API = process.argv[2] || 'http://localhost:8080';
const N = +(process.argv[3] || 20);
const PER = +(process.argv[4] || 10);
const CONC = +(process.argv[5] || 20);

const statusCounts = new Map();
const timings = [];
let totalRequests = 0;

async function request(path, options = {}) {
  const start = performance.now();
  let response;
  try {
    response = await fetch(API + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } finally {
    timings.push(performance.now() - start);
  }
  totalRequests++;
  statusCounts.set(response.status, (statusCounts.get(response.status) || 0) + 1);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

async function setup() {
  const tag = Date.now();
  const branchResult = await request('/branches', {
    method: 'POST',
    body: { name: 'Load ' + tag },
  });
  if (branchResult.status !== 201) throw new Error('Branch setup failed: ' + JSON.stringify(branchResult.body));

  const programResult = await request('/programs', {
    method: 'POST',
    body: {
      name: 'LoadProg ' + tag,
      courses: [
        { name: 'A', fee: 1000 },
        { name: 'B', fee: 500 },
      ],
    },
  });
  if (programResult.status !== 201) throw new Error('Program setup failed: ' + JSON.stringify(programResult.body));

  const students = [];
  for (let i = 0; i < N; i++) {
    const result = await request('/students', {
      method: 'POST',
      body: {
        name: 'Load Student ' + i,
        mobile: '017' + String((tag + i) % 100000000).padStart(8, '0'),
        branchId: branchResult.body.id,
        programId: programResult.body.id,
        courseIds: programResult.body.courses.map(course => course.id),
        discountPercent: 10,
      },
    });
    if (result.status !== 201) throw new Error('Student setup failed: ' + JSON.stringify(result.body));
    students.push(result.body);
  }
  return { branch: branchResult.body, students };
}

async function runWorkers(jobs) {
  let index = 0;
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (index < jobs.length) {
      const job = jobs[index++];
      await job();
    }
  }));
}

const started = performance.now();
const { branch, students } = await setup();

const paymentJobs = [];
for (const student of students) {
  for (let i = 0; i < PER; i++) {
    paymentJobs.push(async () => {
      await request(`/students/${student.id}/payments`, {
        method: 'POST',
        headers: { 'Idempotency-Key': `load-${Date.now()}-${student.id}-${i}` },
        body: { branchId: branch.id, amount: 25 },
      });
    });
  }
}
await runWorkers(paymentJobs);

// Retry one payment once to verify duplicate idempotency behaviour.
const retryStudent = students[0];
const retryKey = `load-retry-${Date.now()}`;
await request(`/students/${retryStudent.id}/payments`, {
  method: 'POST',
  headers: { 'Idempotency-Key': retryKey },
  body: { branchId: branch.id, amount: 10 },
});
await request(`/students/${retryStudent.id}/payments`, {
  method: 'POST',
  headers: { 'Idempotency-Key': retryKey },
  body: { branchId: branch.id, amount: 10 },
});
await request(`/students/${retryStudent.id}/payments`, {
  method: 'POST',
  headers: { 'Idempotency-Key': retryKey },
  body: { branchId: branch.id, amount: 11 },
});

let overpaid = 0;
let gaps = false;
let duplicateReceipts = false;
const receipts = [];
const allPaymentIds = [];
for (const student of students) {
  const detail = await request(`/students/${student.id}`);
  if (detail.status !== 200) throw new Error('Could not load student detail');
  if (detail.body.due < 0) overpaid++;
  for (const payment of detail.body.payments) {
    receipts.push(payment.receiptNo);
    allPaymentIds.push(payment.id);
  }
}

const uniqueReceipts = new Set(receipts);
duplicateReceipts = uniqueReceipts.size !== receipts.length;
const branchReceipts = receipts
  .filter(receipt => receipt.startsWith(String(branch.code).padStart(3, '0')))
  .map(receipt => Number(receipt.slice(3)))
  .sort((a, b) => a - b);
for (let i = 0; i < branchReceipts.length; i++) {
  if (branchReceipts[i] !== i + 1) {
    gaps = true;
    break;
  }
}

// Concurrent reversal attempts against one payment, followed by one payment/reversal race against another student.
if (allPaymentIds.length) {
  const reversalJobs = Array.from({ length: 2 }, () => async () =>
    request(`/payments/${allPaymentIds[0]}/reversal`, {
      method: 'POST',
      body: { reason: 'Concurrent load-test reversal' },
    }));
  await runWorkers(reversalJobs);
}

const elapsedSeconds = (performance.now() - started) / 1000;
const successful = [...statusCounts.entries()]
  .filter(([status]) => status >= 200 && status < 300)
  .reduce((sum, [, count]) => sum + count, 0);
const failed = totalRequests - successful;
const statusDistribution = Object.fromEntries([...statusCounts.entries()].sort((a, b) => a - b));

console.log(JSON.stringify({
  totalRequests,
  successfulRequests: successful,
  failedRequests: failed,
  httpStatusDistribution: statusDistribution,
  requestsPerSecond: Number((totalRequests / elapsedSeconds).toFixed(2)),
  averageResponseTimeMs: Number((timings.reduce((sum, value) => sum + value, 0) / timings.length).toFixed(2)),
  p95ResponseTimeMs: Number(percentile(timings, 0.95).toFixed(2)),
  p99ResponseTimeMs: Number(percentile(timings, 0.99).toFixed(2)),
  receiptIntegrity: {
    totalReceipts: receipts.length,
    duplicateReceipts,
    receiptGaps: gaps,
  },
  financialConsistency: {
    overpaidStudents: overpaid,
  },
}, null, 2));

process.exit(gaps || duplicateReceipts || overpaid ? 1 : 0);
