# Student Fee & Due Ledger

A full-stack student fee management system for educational institutions, built with **.NET 8, React, PostgreSQL, and Redis**.

The application supports branch and program setup, student admission, fee calculation, payment collection, receipt generation, payment reversal, daily collection reports, and outstanding due reports.

<p align="center">
  <img src="docs/screenshots/Setup%20page%20with%20branch%20and%20program..png" alt="Student Fee Ledger setup page" width="850" />
</p>

<p align="center">
  <strong>.NET 8 · React 18 · PostgreSQL 16 · Redis 7 · Docker</strong>
</p>

---

## Table of Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Configuration](#environment-configuration)
- [Application Workflow](#application-workflow)
- [API Documentation](#api-documentation)
- [Business Rules and Data Integrity](#business-rules-and-data-integrity)
- [Load Testing](#load-testing)
- [Known Limitations](#known-limitations)

## Features

### Branch and Academic Setup
- Create and manage branches.
- Create academic programs with multiple courses.
- Configure course fees.
- Automatically assign branch codes.

### Student Management
- Admit students into a selected branch and program.
- Select multiple courses during admission.
- Apply percentage-based discounts.
- Search students by name or mobile number.
- View student fee details, payment history, and outstanding dues.

### Payment Management
- Collect partial or full payments.
- Generate unique 10-digit receipts.
- Prevent overpayment.
- Reverse an existing payment with a recorded reason.
- Protect against duplicate payment submissions using idempotency keys.

### Reports
- Daily branch-wise collection report.
- Payment and reversal summaries.
- Program-wise outstanding due report.

### Reliability
- PostgreSQL transactions and row-level locking.
- Immutable payment records.
- Database-enforced uniqueness constraints.
- Redis read caching for branch and program lists.
- Bangladesh timezone-aware reporting (UTC+6).

## Screenshots

| Screen | Screenshot |
|---|---|
| Setup with branch and program | [docs/screenshots/Setup page with branch and program..png](docs/screenshots/Setup%20page%20with%20branch%20and%20program..png) |
| Student Admission | [docs/screenshots/Student admission form..png](docs/screenshots/Student%20admission%20form..png) |
| Student List | [docs/screenshots/Student list with sample records..png](docs/screenshots/Student%20list%20with%20sample%20records..png) |
| Student Details & Payments | [docs/screenshots/Student details showing payment and receipt history..png](docs/screenshots/Student%20details%20showing%20payment%20and%20receipt%20history..png) |
| Daily Collections | [docs/screenshots/Daily collection report..png](docs/screenshots/Daily%20collection%20report..png) |

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 |
| Build Tool | Vite |
| Backend | ASP.NET Core .NET 8 Minimal API |
| Data Access | Dapper |
| Database | PostgreSQL 16 |
| Cache | Redis 7 |
| Database Driver | Npgsql |
| Containerization | Docker Compose |
| Load Testing | Node.js |

## System Architecture

```mermaid
flowchart TD
    U[Cashier / User] --> UI[React 18 + Vite]
    UI --> API[ASP.NET Core .NET 8 Minimal API]
    API --> DB[(PostgreSQL)]
    API --> CACHE[(Redis Cache)]

    DB --> S[Students, Enrollments]
    DB --> P[Payments and Reversals]
    DB --> R[Receipts and Reports]

    CACHE --> C[Branches and Programs]
```

### Architecture Overview

1. The React frontend communicates with the backend through HTTP APIs.
2. The .NET 8 backend handles validation and business logic.
3. PostgreSQL is the source of truth for students, fees, payments, receipts, and reversals.
4. Redis caches frequently accessed branch and program data.
5. Financial correctness does not depend on Redis availability.

## Project Structure

```text
student-fee-ledger/
│
├── backend/
│   ├── Endpoints.cs
│   ├── Program.cs
│   ├── Support.cs
│   ├── schema.sql
│   ├── Ledger.Api.csproj
│   └── .gitignore
│
├── frontend/
│   ├── src/
│   │   ├── pages/
│   │   │   ├── Admission.jsx
│   │   │   ├── Collections.jsx
│   │   │   ├── Setup.jsx
│   │   │   ├── StudentDetail.jsx
│   │   │   └── Students.jsx
│   │   ├── App.jsx
│   │   ├── api.js
│   │   ├── index.css
│   │   └── main.jsx
│   ├── package.json
│   └── .env.example
│
├── loadtest/
│   └── load.mjs
│
├── docs/
│   └── screenshots/
│
├── DECISIONS.md
├── docker-compose.yml
└── README.md
```

## Getting Started

### Prerequisites

Install the following tools:

- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)
- [Node.js](https://nodejs.org/) (18 or newer)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Git](https://git-scm.com/)

### 1. Clone the repository

```bash
git clone https://github.com/Asif20121/student-fee-ledger.git
cd student-fee-ledger
```

### 2. Start PostgreSQL and Redis

Make sure Docker Desktop is running.

```bash
docker compose up -d
```

Verify the containers:

```bash
docker compose ps
```

Default local development services:

| Service | Address |
|---|---|
| PostgreSQL | localhost:5432 |
| Redis | localhost:6379 |

The database schema is initialized automatically when the backend starts.

### 3. Start the backend

Open a terminal:

```bash
cd backend
dotnet restore
dotnet build
dotnet run
```

Backend URL:

```text
http://localhost:8080
```

Health check:

```text
http://localhost:8080/health
```

Expected response:

```json
{
  "status": "ok"
}
```

### 4. Start the frontend

Open another terminal from the project root:

```bash
cd frontend
```

Create a local environment file.

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Install dependencies and start Vite:

```bash
npm install
npm run dev
```

Frontend URL:

```text
http://localhost:5173
```

### 5. Initial application setup

1. Open the frontend in your browser.
2. Navigate to **Setup**.
3. Create a branch.
4. Create a program and add at least one course.
5. Select the active branch.
6. Admit a student.
7. Collect a payment and verify the receipt.
8. Review the student's outstanding due and daily collection report.

## Environment Configuration

### Backend

The backend supports the following environment variables:

| Variable | Default | Description |
|---|---|---|
| `POSTGRES_CONNECTION` | `Host=localhost;Port=5432;Database=ledger;Username=ledger;Password=ledger` | PostgreSQL connection string |
| `REDIS_CONNECTION` | `localhost:6379` | Redis connection |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:4173` | Allowed frontend origins |
| `ASPNETCORE_URLS` | `http://localhost:8080` | Backend listening address |

### Frontend

| Variable | Default | Description |
|---|---|---|
| `VITE_API_URL` | `http://localhost:8080` | Backend API base URL |

For local development, the provided defaults are sufficient.

**Security note:** The Docker Compose credentials are for local development only. Use secure credentials and restrict CORS origins in production. Do not commit real secrets or `.env` files.

## Application Workflow

```mermaid
flowchart TD
    A[Create Branch] --> B[Create Program]
    B --> C[Configure Courses and Fees]
    C --> D[Admit Student]
    D --> E[Calculate Fee and Discount]
    E --> F[Collect Payment]
    F --> G[Generate Receipt]
    G --> H[Update Outstanding Due]
    H --> I[View Collection and Due Reports]
```

## API Documentation

**Try every endpoint in the browser (Swagger UI):** start the backend (`dotnet run` in `backend/`, or `docker compose --profile full up -d --build` to run the API in Docker) and open <http://localhost:8080/swagger>. Use *Try it out* on any endpoint. Set `ENABLE_SWAGGER=false` to turn it off. Use either `dotnet run` or the Docker `api` service, not both (both use port 8080).

Base URL:

```text
http://localhost:8080
```

All request and response bodies use JSON.

### Health Check

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Backend health status |

### Branches

| Method | Endpoint | Description |
|---|---|---|
| POST | `/branches` | Create a branch |
| GET | `/branches` | List branches |

Create branch:

```http
POST /branches
Content-Type: application/json
```

```json
{
  "name": "Main Branch"
}
```

### Programs and Courses

| Method | Endpoint | Description |
|---|---|---|
| POST | `/programs` | Create a program with courses |
| GET | `/programs` | List programs and courses |
| PATCH | `/courses/{courseId}` | Update a course name and/or fee (`{name?, fee?}`); existing students are unaffected |
| DELETE | `/courses/{courseId}` | Delete an unused course, or archive it if students are enrolled (the last active course of a program cannot be removed) |
| POST | `/programs/{programId}/courses` | Add a course to an existing program (`{name, fee}`) |
| PATCH | `/programs/{programId}` | Rename a program (`{name}`) |
| DELETE | `/programs/{programId}` | Delete an unused program, or archive it if students are enrolled |

Create program:

```http
POST /programs
Content-Type: application/json
```

```json
{
  "name": "Software Development",
  "courses": [
    {
      "name": "Web Development",
      "fee": 15000
    },
    {
      "name": "Database Management",
      "fee": 10000
    }
  ]
}
```

Update course fee:

```http
PATCH /courses/{courseId}
Content-Type: application/json
```

```json
{
  "fee": 18000
}
```

### Students

| Method | Endpoint | Description |
|---|---|---|
| POST | `/students` | Admit a student |
| GET | `/students` | List students |
| GET | `/students?search={query}` | Search by name or mobile |
| GET | `/students/{studentId}` | Get student details |

Admit student:

```http
POST /students
Content-Type: application/json
```

```json
{
  "name": "Rahim Ahmed",
  "mobile": "01712345678",
  "branchId": "BRANCH_UUID",
  "programId": "PROGRAM_UUID",
  "courseIds": [
    "COURSE_UUID_1",
    "COURSE_UUID_2"
  ],
  "discountPercent": 10
}
```

Replace the example UUID values with IDs returned by the relevant API requests.

### Payments

| Method | Endpoint | Description |
|---|---|---|
| POST | `/students/{studentId}/payments` | Collect a payment |

Collect payment:

```http
POST /students/{studentId}/payments
Content-Type: application/json
Idempotency-Key: unique-request-key
```

```json
{
  "branchId": "BRANCH_UUID",
  "amount": 5000,
  "receivedAt": "2026-12-09T10:30:00+06:00"
}
```

`receivedAt` is optional. If omitted, the backend uses the current time.

The `Idempotency-Key` header is optional but recommended. Reusing the same key with the same payment data returns the existing payment instead of creating another receipt. Reusing it with different student, branch, amount, or payment-time data returns HTTP 409.

### Payment Reversal

| Method | Endpoint | Description |
|---|---|---|
| POST | `/payments/{paymentId}/reversal` | Reverse a payment |

Request:

```http
POST /payments/{paymentId}/reversal
Content-Type: application/json
```

```json
{
  "reason": "Payment entered incorrectly"
}
```

A payment can only be reversed once.

### Reports

| Method | Endpoint | Description |
|---|---|---|
| GET | `/branches/{branchId}/collections?date=YYYY-MM-DD` | Daily collection report |
| GET | `/branches/{branchId}/due-report` | Program-wise outstanding dues |

Example:

```http
GET /branches/BRANCH_UUID/collections?date=2026-12-09
```

```http
GET /branches/BRANCH_UUID/due-report
```

### API Error Responses

Errors are returned in a consistent JSON format:

```json
{
  "error": "বাংলা error message"
}
```

| HTTP Status | Meaning |
|---|---|
| 200 | Successful request |
| 201 | Resource created |
| 400 | Invalid input |
| 404 | Resource not found |
| 409 | Duplicate or conflicting operation |
| 422 | Business rule violation |
| 503 | Database or concurrency-related service issue |
| 500 | Unexpected server error |

## Business Rules and Data Integrity

### Receipt Number Generation

Each receipt contains exactly 10 digits:

```text
BBBSSSSSSS
```

- `BBB`: Three-digit branch code.
- `SSSSSSS`: Seven-digit sequential number for that branch.

Receipt counters are updated inside the same PostgreSQL transaction as the payment. This protects against duplicate numbers and gaps caused by rolled-back payment transactions.

### Fee Snapshot

Course fees are copied into the student's enrollment records during admission.

Updating a course fee later does not change the fee already assigned to existing students.

### Payment Safety

- Payments are immutable.
- Reversals are stored separately.
- Each payment can only be reversed once.
- PostgreSQL row-level locking protects concurrent payment operations.
- Payments exceeding the student's outstanding due are rejected.
- Idempotency keys protect against duplicate requests and network retries.

### Discount Calculation

Discounts use decimal arithmetic and round-half-up behavior. Discount percentages must be between 0 and 100, with a maximum of two decimal places.

### Bangladesh Timezone

All timestamps are stored in PostgreSQL as UTC timestamps. Business-day collection reporting uses Bangladesh time (UTC+6).

### Redis Usage

Redis is used only for read caching:

- Branch lists.
- Program and course lists.

Financial calculations, payment records, receipt counters, and concurrency controls remain in PostgreSQL.

For additional design details, see [DECISIONS.md](DECISIONS.md).

## Automated Testing

An xUnit/PostgreSQL integration test project is located in:

```text
backend.tests/
```

Run it with:

```bash
dotnet restore backend.tests/Ledger.Api.Tests.csproj
dotnet test backend.tests/Ledger.Api.Tests.csproj
```

The test project uses Testcontainers for PostgreSQL. Docker must be available to run it.

## Load Testing

A load-test script is included:

```text
loadtest/load.mjs
```

Run it from the project root:

```bash
node loadtest/load.mjs http://localhost:8080 50 20 50
```

The script reports request status counts and throughput, and checks payment-related invariants such as:

- Receipt number gaps.
- Duplicate receipt numbers.
- Overpayment.

A non-zero exit code indicates that an invariant check failed.

Actual load-test results must be recorded only after running the script against a working local or Docker deployment.

## Known Limitations

- No authentication or role-based access control is implemented; the setup endpoints are not protected by login.
- Testcontainers and Docker availability are required for the PostgreSQL integration suite.
- Receipt allocation is serialized within each branch to preserve gapless receipt numbering.

## Author

**Asif Mostofa Md. Nishat**

GitHub: [@Asif20121](https://github.com/Asif20121)

Repository: [student-fee-ledger](https://github.com/Asif20121/student-fee-ledger)

---

If you find an issue or have a suggestion, feel free to open a GitHub issue.