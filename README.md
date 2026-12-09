# Student Fee ও Due Ledger

Backend: .NET 8 (minimal API + Dapper) · PostgreSQL · Redis — Frontend: React 18 (Vite).
Design সিদ্ধান্তগুলো `DECISIONS.md`-এ।

## চালানোর ধাপ

প্রয়োজন: .NET 8 SDK, Node 18+, Docker (Postgres/Redis-এর জন্য)।

```bash
# 1) Postgres + Redis
docker compose up -d

# 2) Backend  (http://localhost:8080) — table নিজে তৈরি হয়
cd backend
dotnet run

# 3) Frontend (http://localhost:5173)
cd frontend
cp .env.example .env      # VITE_API_URL বদলাতে চাইলে এখানে
npm install
npm run dev
```

প্রথমবার UI খুলে **Setup** থেকে একটা branch ও একটা program (course সহ) বানান, তারপর উপরের dropdown থেকে branch বাছাই করে ভর্তি/payment শুরু করুন।

## Environment variable

| নাম | default | কাজ |
|---|---|---|
| `POSTGRES_CONNECTION` | `Host=localhost;Port=5432;Database=ledger;Username=ledger;Password=ledger` | Npgsql connection string |
| `REDIS_CONNECTION` | `localhost:6379` | Redis |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:4173` | কমা দিয়ে আলাদা; `*` দিলে সব |
| `ASPNETCORE_URLS` | `http://localhost:8080` | listen address |
| `VITE_API_URL` (frontend) | `http://localhost:8080` | backend URL |

Redis বন্ধ থাকলেও app চলে (cache ছাড়া)।

## API
`POST/GET /branches`, `POST/GET /programs`, `PATCH /courses/{id}`, `POST/GET /students` (`?search=`), `GET /students/{id}`,
`POST /students/{id}/payments`, `POST /payments/{id}/reversal`, `GET /branches/{id}/collections?date=YYYY-MM-DD`,
bonus: `GET /branches/{id}/due-report`. Error হলে সবসময় `{"error": "<বাংলা বার্তা>"}`।
Payment-এ ঐচ্ছিক `Idempotency-Key` header নেয় (UI নিজে পাঠায়)।

## Load test (bonus)
```bash
node loadtest/load.mjs http://localhost:8080 50 20 50
```
ফেরত আসে status count, req/sec, এবং receipt নম্বরে gap/duplicate ও over-payment আছে কিনা — থাকলে exit code 1।

**ফলাফল:** _(নিজের মেশিনে চালিয়ে এখানে বসান)_
