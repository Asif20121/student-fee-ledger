# DECISIONS

## ১. Receipt নম্বর (gapless, branch-চেনা)
- ফরম্যাট: `BBB` + `SSSSSSS` = ১০ digit। `BBB` = branch-এর `code` (তৈরির সময় ১, ২, ৩… ক্রমে দেওয়া, সর্বোচ্চ ৯৯৯), `SSSSSSS` = ওই branch-এর ধারাবাহিক নম্বর (সর্বোচ্চ ৯,৯৯৯,৯৯৯)। সীমা পার হলে স্পষ্ট 422।
- Counter থাকে `branches.last_receipt_seq`-এ। Payment-এর **একই DB transaction-এ** `UPDATE branches SET last_receipt_seq = last_receipt_seq + 1 … RETURNING` হয় এবং এটা transaction-এর **একদম শেষ ধাপ** (due check-এর পর, INSERT-এর ঠিক আগে)। তাই:
  - কোনো ধাপে ব্যর্থ হলে rollback-এ counter-ও ফিরে যায় → নম্বর বাদ পড়ে না।
  - Row lock commit পর্যন্ত থাকে → দুই transaction একই নম্বর পায় না, নম্বর commit-এর ক্রমে বিলি হয়।
  - Redis/DB sequence ইচ্ছা করে ব্যবহার করিনি: দুটোই rollback-এ নম্বর "পোড়ায়" (gap), আর Redis হারালে duplicate-এর ঝুঁকি।
- Trade-off: একই branch-এর payment-গুলো এই row-এ এক এক করে চলে (lock ধরা থাকে মিলিসেকেন্ড)। Gapless নম্বরের জন্য এটাই মূল্য; ভিন্ন branch পরস্পরকে আটকায় না। (Load test script দিয়ে মাপা যায়।)
- Reverse হওয়া payment-এর row ও receipt নম্বর থেকেই যায়, counter কখনো পিছোয় না → নম্বর আর কেউ পায় না।

## ২. একসাথে চলা কাজ (concurrency, একাধিক instance)
- Payment ও reversal দুটোই শুরুতে `SELECT … FROM students WHERE id=@id FOR UPDATE` করে। Lock Postgres-এ, তাই যত instance-ই চলুক কাজ করে।
- Payment-এ lock-এর পরে due হিসাব হয় → একসাথে ১০ জন cashier আসলেও due-এর বেশি যায় না (422)।
- Lock ক্রম সবসময়: student → branch। Reversal শুধু student lock করে → deadlock নেই।

## ৩. Fee snapshot
ভর্তির সময় `enrollments`-এ প্রতিটা course-এর নাম, fee ও discount **কপি** হয়; student-এ `total_fee / discount_amount / total_payable` সংরক্ষিত। পরে `PATCH /courses/{id}` শুধু `courses.fee` বদলায়, তাই পুরোনো student-এর কিছুই বদলায় না।

## ৪. Rounding
`discount = round_half_up(totalFee × pct ÷ 100)` — `decimal` হিসাব (float নয়), `MidpointRounding.AwayFromZero` (৮৭.৫ → ৮৮)। `pct` ০–১০০, দশমিকের পর ≤ ২ ঘর, না হলে 400।
Course-wise discount দেখাতে cumulative পদ্ধতি: i-তম course-এর discount = R(প্রথম i টা course-এর fee-যোগ × pct) − R(আগের i−1 টার)। এতে অংশগুলোর যোগফল সবসময় মোট discount-এর সমান।

## ৫. Payment অপরিবর্তনীয়, reverse আলাদা row
`payments` কখনো update/delete হয় না — DB trigger (`forbid_mutation`) দিয়ে আটকানো (`payment_reversals`, `enrollments`-ও)। Reverse = `payment_reversals`-এ আলাদা row, `UNIQUE(payment_id)`; দ্বিতীয়বার চেষ্টা `ON CONFLICT DO NOTHING` → 409।
`due = totalPayable − Σ(reverse-না-হওয়া payment)` — সবসময় হিসাব করা, আলাদা balance column নেই, তাই out-of-sync হওয়ার সুযোগ নেই।

## ৬. সময় ও "দিন"
- DB-তে সব `timestamptz` (UTC)। "দিন" = Asia/Dhaka = fixed UTC+৬ (বাংলাদেশে ২০০৯ থেকে DST নেই; Linux container-এ tzdata না থাকার ঝুঁকিও এড়ানো গেল)। দিনের সীমা `[00:00+06:00, পরদিন 00:00+06:00)` — server-এর timezone কোনো ভূমিকা রাখে না।
- `receivedAt`-এ offset/`Z` থাকলে সেটা মানা হয়; offset **না** থাকলে বাংলাদেশ সময় ধরা হয়। ভবিষ্যতের হলে 422। না দিলে server-এর "এখন"। (UI সময় না দিলে পাঠায়ই না, যাতে cashier-এর computer-এর ভুল ঘড়ি সমস্যা না করে।)
- Collection report: payment গোনা হয় `received_at`-এর দিনে, reversal `reversed_at`-এর দিনে, **মূল payment-এর branch-এ**। Report-এ payment-এর পাশে "পরে reverse হয়েছে" চিহ্ন ইচ্ছা করে দিইনি, যাতে পুরোনো দিনের report হুবহু একই থাকে।
- UI সব সময় `Intl` দিয়ে `Asia/Dhaka`-তে দেখায়।

## ৭. Redis-এ কী রাখা হয়েছে
শুধু read-cache: `GET /branches` ও `GET /programs` (setup-এর ডেটা: বেশি পড়া, কম বদলায়)। Write-এ key মুছে দেওয়া হয়, তাছাড়া ৬০ সেকেন্ড TTL। Redis-এ **কোনো সঠিকতার জিনিস নেই** (receipt counter, lock, due, idempotency সবই Postgres-এ) — Redis বন্ধ/খালি হলেও টাকার হিসাব ঠিক থাকে, শুধু cache miss হয়। Cache-এ fee ≤ ৬০ সেকেন্ড পুরোনো দেখাতে পারে, কিন্তু ভর্তির সময় fee সবসময় DB থেকে পড়া হয়, আর ভর্তির পর পর্দায় আসল fee দেখানো হয়।

## ৮. Double-click / retry
- UI: দ্বিগুণ-চাপ আটকাতে `useRef` flag + disabled button।
- Server: UI প্রতিটা "টাকা নাও" প্রচেষ্টায় `Idempotency-Key` পাঠায় (সফল হলে নতুন key)। একই key আবার এলে একই payment ফেরত (200), নতুন receipt নয়।
- একই key অন্য student, branch, amount বা received-at-এর জন্য পুনরায় ব্যবহার করলে 409। Student/branch/amount/normalized received-at থেকে SHA-256 fingerprint তৈরি করা হয় এবং PostgreSQL-এর payment row-তে সংরক্ষিত হয়।
- Idempotency key Postgres-এ globally unique (`UNIQUE`/partial unique index)। Redis-এ নেই। Network কেটে গেলে retry নিরাপদ।
- Reversal স্বভাবতই একবার: দ্বিতীয় চাপে 409 ও UI list refresh করে।

## ৯. অন্যান্য সিদ্ধান্ত
- **Status code:** ভুল/অসম্পূর্ণ input → 400; ব্যবসার নিয়ম (due-এর বেশি, ভবিষ্যৎ সময়, course ভুল program-এর) → 422; না পাওয়া → 404; duplicate/আগেই reverse → 409। Body সবসময় `{"error": "বাংলা বার্তা"}`; UI সেটাই দেখায়।
- **Branch-এর ভূমিকা:** Payment-এর branch = cashier-এর বাছাই করা branch (request-এ `branchId`); ভর্তির branch student-এ সংরক্ষিত (bonus due report সেটা দিয়ে)।
- **Duplicate student:** `UNIQUE(mobile, program)` — একই নম্বর একই program-এ দুইবার ভর্তি হবে না (double submit ঠেকায়); একই নম্বর ভিন্ন program-এ পারবে।
- **মোবাইল:** বাংলাদেশি ফরম্যাট (`01[3-9]xxxxxxxx`, `+88`/`88` prefix সহ হলে সরিয়ে normalize)।
- **Fee ≥ ১ টাকা;** ১০০% discount-এ payable ০ → সরাসরি "due নেই"। Amount সর্বোচ্চ ১০০ কোটি (overflow রোধ)।
- **Setup (admin) আলাদা auth ছাড়া** — brief অনুযায়ী login নেই। Student তালিকায় pagination নেই (brief: "সব student"); বেশি ডেটায় limit/offset যোগ করা সহজ।
- Schema startup-এ `schema.sql` চালিয়ে তৈরি হয় (`IF NOT EXISTS`, advisory lock → একাধিক instance একসাথে উঠলেও নিরাপদ)।

## ১০. সীমাবদ্ধতা (সৎভাবে)
- Automated test লিখিনি; `loadtest/load.mjs` invariant যাচাই করে।
- Branch-প্রতি payment throughput receipt-row lock দ্বারা সীমিত (§১)।
- Redis cache-এ invalidate ও refill-এর race-এ সর্বোচ্চ ৬০ সেকেন্ড পুরোনো তালিকা দেখা সম্ভব।
