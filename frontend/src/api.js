const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('সার্ভারের সাথে সংযোগ করা যায়নি। Server চালু আছে কিনা ও ইন্টারনেট ঠিক আছে কিনা দেখে আবার চেষ্টা করুন।', 0);
  }
  let data = null;
  const text = await res.text();
  if (text) { try { data = JSON.parse(text); } catch { /* not json */ } }
  if (!res.ok) throw new ApiError(data?.error || `সমস্যা হয়েছে (কোড ${res.status})। আবার চেষ্টা করুন।`, res.status);
  return data;
}
