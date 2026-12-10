using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Dapper;
using Npgsql;

namespace Ledger.Api;

public static class Endpoints
{
    // sum of payments that have NOT been reversed (payments table is append-only, reversal is a separate row)
    const string PaidSql = "COALESCE(SUM(p.amount),0)::bigint";
    const string NotReversed = "NOT EXISTS (SELECT 1 FROM payment_reversals r WHERE r.payment_id = p.id)";
    static readonly TimeSpan DhakaOffset = TimeSpan.FromHours(6); // Asia/Dhaka, no DST since 2009
    static readonly TimeSpan Ttl = TimeSpan.FromSeconds(60);
    static readonly Regex MobileRx = new(@"^(?:\+?88)?(01[3-9]\d{8})$", RegexOptions.Compiled);
    static readonly Regex OffsetRx = new(@"(Z|[+-]\d{2}(:?\d{2})?)$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    public static void Map(WebApplication app)
    {
        app.MapPost("/branches", CreateBranch);
        app.MapGet("/branches", ListBranches);
        app.MapPost("/programs", CreateProgram);
        app.MapGet("/programs", ListPrograms);
        app.MapPatch("/courses/{courseId:guid}", UpdateCourse);
        app.MapDelete("/courses/{courseId:guid}", DeleteCourse);
        app.MapPost("/programs/{programId:guid}/courses", AddCourse);
        app.MapPatch("/programs/{programId:guid}", RenameProgram);
        app.MapDelete("/programs/{programId:guid}", DeleteProgram);
        app.MapPost("/students", Admit);
        app.MapGet("/students", ListStudents);
        app.MapGet("/students/{studentId:guid}", GetStudent);
        app.MapPost("/students/{studentId:guid}/payments", CreatePayment);
        app.MapPost("/payments/{paymentId:guid}/reversal", Reverse);
        app.MapGet("/branches/{branchId:guid}/collections", Collections);
        app.MapGet("/branches/{branchId:guid}/due-report", DueReport);
    }

    public static string DescribeConflict(string? constraint) => constraint switch
    {
        "ux_branches_name" => "এই নামে branch আগেই আছে।",
        "ux_programs_name" => "এই নামে program আগেই আছে।",
        "ux_courses_program_name" => "একই program-এ একই নামের দুটো course হবে না।",
        "ux_students_mobile_program" => "এই মোবাইল নম্বর দিয়ে এই program-এ আগেই ভর্তি করা হয়েছে।",
        _ => "এই তথ্য আগেই সংরক্ষিত আছে।"
    };

    // ------------------------------------------------------------ helpers
    static string Clean(string? s, string label, int max)
    {
        var t = (s ?? "").Trim();
        if (t.Length == 0) throw ApiException.Bad($"{label} দিতে হবে।");
        if (t.Length > max) throw ApiException.Bad($"{label} সর্বোচ্চ {max} অক্ষরের হতে পারে।");
        return t;
    }

    static long Fee(long? f)
    {
        if (f is null || f < 1 || f > 100_000_000) throw ApiException.Bad("Fee ১ থেকে ১০,০০,০০,০০০ টাকার মধ্যে পূর্ণ সংখ্যা হতে হবে।");
        return f.Value;
    }

    // exact .5 rounds up (87.5 -> 88); decimal arithmetic keeps it exact for pct with <= 2 decimals
    static long RoundHalfUp(decimal v) => (long)Math.Round(v, 0, MidpointRounding.AwayFromZero);

    static string NormalizeMobile(string? raw)
    {
        var s = Regex.Replace(raw ?? "", @"[\s\-]", "");
        var m = MobileRx.Match(s);
        if (!m.Success) throw ApiException.Bad("মোবাইল নম্বর সঠিক নয়। উদাহরণ: 01712345678");
        return m.Groups[1].Value;
    }

    // ISO-8601 with offset/Z is honoured; a value WITHOUT offset is read as Bangladesh time (never server-local time)
    static DateTime ParseWhen(string raw)
    {
        var s = raw.Trim();
        if (!s.Contains('T')) throw ApiException.Bad("সময়ের ফরম্যাট সঠিক নয়।");
        if (OffsetRx.IsMatch(s))
        {
            if (!DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var o))
                throw ApiException.Bad("সময়ের ফরম্যাট সঠিক নয়।");
            return o.UtcDateTime;
        }
        if (!DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var dt))
            throw ApiException.Bad("সময়ের ফরম্যাট সঠিক নয়।");
        return new DateTimeOffset(DateTime.SpecifyKind(dt, DateTimeKind.Unspecified), DhakaOffset).UtcDateTime;
    }

    static DateTime DhakaDayStartUtc(DateOnly d) =>
        new DateTimeOffset(d.ToDateTime(TimeOnly.MinValue), DhakaOffset).UtcDateTime;

    static string EscapeLike(string s) => s.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");

    static string IdempotencyFingerprint(Guid studentId, Guid branchId, long amount, string? receivedAt)
    {
        var normalizedReceivedAt = string.IsNullOrWhiteSpace(receivedAt)
            ? "current"
            : ParseWhen(receivedAt).ToString("O", CultureInfo.InvariantCulture);
        var input = $"{studentId:N}|{branchId:N}|{amount}|{normalizedReceivedAt}";
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(bytes);
    }

    static async Task<long> PaidOf(NpgsqlConnection conn, Guid studentId, NpgsqlTransaction? tx = null) =>
        await conn.ExecuteScalarAsync<long>(
            $"SELECT {PaidSql} FROM payments p WHERE p.student_id=@studentId AND {NotReversed}", new { studentId }, tx);

    // ------------------------------------------------------------ branches
    static async Task<IResult> CreateBranch(CreateBranchReq req, NpgsqlDataSource ds, Cache cache)
    {
        var name = Clean(req.Name, "Branch-এর নাম", 100);
        await using var conn = await ds.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();
        await conn.ExecuteAsync("SELECT pg_advisory_xact_lock(727002)", transaction: tx); // serialise code allocation
        var code = await conn.ExecuteScalarAsync<int>("SELECT COALESCE(MAX(code),0)+1 FROM branches", transaction: tx);
        if (code > 999) throw ApiException.Rule("সর্বোচ্চ ৯৯৯টি branch তৈরি করা যায়।");
        var b = new BranchDto { Id = Guid.NewGuid(), Code = code, Name = name };
        await conn.ExecuteAsync("INSERT INTO branches(id,code,name) VALUES(@Id,@Code,@Name)", b, tx);
        await tx.CommitAsync();
        await cache.Invalidate("branches:v1");
        return Results.Created($"/branches/{b.Id}", b);
    }

    static async Task<IResult> ListBranches(NpgsqlDataSource ds, Cache cache)
    {
        var list = await cache.GetOrSet("branches:v1", async () =>
        {
            await using var conn = await ds.OpenConnectionAsync();
            return (await conn.QueryAsync<BranchDto>("SELECT id, code, name FROM branches ORDER BY code")).ToList();
        }, Ttl);
        return Results.Ok(list);
    }

    // ------------------------------------------------------------ programs / courses
    static async Task<IResult> CreateProgram(CreateProgramReq req, NpgsqlDataSource ds, Cache cache)
    {
        var name = Clean(req.Name, "Program-এর নাম", 150);
        var input = req.Courses ?? new List<CourseReq>();
        if (input.Count == 0) throw ApiException.Bad("কমপক্ষে একটা course দিন।");
        if (input.Count > 50) throw ApiException.Bad("একটা program-এ সর্বোচ্চ ৫০টি course দেওয়া যায়।");
        var courses = input.Select(c => new CourseDto
        {
            Id = Guid.NewGuid(), Name = Clean(c.Name, "Course-এর নাম", 150), Fee = Fee(c.Fee)
        }).ToList();
        if (courses.Select(c => c.Name.ToLowerInvariant()).Distinct().Count() != courses.Count)
            throw ApiException.Bad("একই program-এ একই নামের দুটো course হবে না।");

        var program = new ProgramDto { Id = Guid.NewGuid(), Name = name, Courses = courses };
        await using var conn = await ds.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();
        await conn.ExecuteAsync("INSERT INTO programs(id,name) VALUES(@Id,@Name)", new { program.Id, program.Name }, tx);
        var pos = 0;
        foreach (var c in courses)
        {
            await conn.ExecuteAsync(
                "INSERT INTO courses(id,program_id,name,fee,position) VALUES(@Id,@pid,@Name,@Fee,@pos)",
                new { c.Id, pid = program.Id, c.Name, c.Fee, pos = pos++ }, tx);
        }
        await tx.CommitAsync();
        await cache.Invalidate("programs:v1");
        return Results.Created($"/programs/{program.Id}", program);
    }

    static async Task<IResult> ListPrograms(NpgsqlDataSource ds, Cache cache)
    {
        var list = await cache.GetOrSet("programs:v1", async () =>
        {
            await using var conn = await ds.OpenConnectionAsync();
            var rows = await conn.QueryAsync<FlatCourseRow>(@"
                SELECT p.id AS program_id, p.name AS program_name, c.id AS course_id, c.name AS course_name, c.fee
                FROM programs p JOIN courses c ON c.program_id = p.id
                WHERE NOT p.archived AND NOT c.archived
                ORDER BY p.created_at DESC, p.id, c.position, c.name");
            var result = new List<ProgramDto>();
            foreach (var r in rows)
            {
                var last = result.LastOrDefault();
                if (last is null || last.Id != r.ProgramId)
                {
                    last = new ProgramDto { Id = r.ProgramId, Name = r.ProgramName };
                    result.Add(last);
                }
                last.Courses.Add(new CourseDto { Id = r.CourseId, Name = r.CourseName, Fee = r.Fee });
            }
            return result;
        }, Ttl);
        return Results.Ok(list);
    }

    static async Task<IResult> UpdateCourse(Guid courseId, UpdateCourseReq req, NpgsqlDataSource ds, Cache cache)
    {
        if (req.Name is null && req.Fee is null) throw ApiException.Bad("Course-এর নাম বা fee-র অন্তত একটা দিন।");
        var name = req.Name is null ? null : Clean(req.Name, "Course-এর নাম", 150);
        long? fee = req.Fee is null ? null : Fee(req.Fee);
        await using var conn = await ds.OpenConnectionAsync();
        // enrollments hold their own name/fee snapshot, so existing students are untouched
        var c = await conn.QuerySingleOrDefaultAsync<CourseDto>(
            "UPDATE courses SET name = COALESCE(@name, name), fee = COALESCE(@fee, fee) WHERE id=@courseId AND NOT archived RETURNING id, name, fee",
            new { name, fee, courseId });
        if (c is null) throw ApiException.NotFound("Course পাওয়া যায়নি।");
        await cache.Invalidate("programs:v1");
        return Results.Ok(c);
    }

    static async Task<IResult> AddCourse(Guid programId, CourseReq req, NpgsqlDataSource ds, Cache cache)
    {
        var c = new CourseDto { Id = Guid.NewGuid(), Name = Clean(req.Name, "Course-এর নাম", 150), Fee = Fee(req.Fee) };
        await using var conn = await ds.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();
        var ok = await conn.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM programs WHERE id=@programId AND NOT archived)", new { programId }, tx);
        if (!ok) throw ApiException.NotFound("Program পাওয়া যায়নি।");
        await conn.ExecuteAsync(@"INSERT INTO courses(id,program_id,name,fee,position)
            VALUES(@Id,@programId,@Name,@Fee,(SELECT COALESCE(MAX(position),-1)+1 FROM courses WHERE program_id=@programId))",
            new { c.Id, programId, c.Name, c.Fee }, tx);
        await tx.CommitAsync();
        await cache.Invalidate("programs:v1");
        return Results.Created($"/courses/{c.Id}", c);
    }

    // A course that students are enrolled in can never disappear (their fee snapshot references it):
    // it is archived instead (hidden from new admissions). An unused course is really deleted.
    static async Task<IResult> DeleteCourse(Guid courseId, NpgsqlDataSource ds, Cache cache)
    {
        await using var conn = await ds.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();
        var info = await conn.QuerySingleOrDefaultAsync<CourseDelInfo>(@"
            SELECT c.program_id,
                   EXISTS(SELECT 1 FROM enrollments e WHERE e.course_id = c.id) AS used,
                   (SELECT COUNT(*) FROM courses x WHERE x.program_id = c.program_id AND NOT x.archived)::int AS active
            FROM courses c WHERE c.id=@courseId AND NOT c.archived FOR UPDATE OF c", new { courseId }, tx);
        if (info is null) throw ApiException.NotFound("Course পাওয়া যায়নি।");
        if (info.Active <= 1) throw ApiException.Rule("Program-এ কমপক্ষে একটা course থাকতে হবে। শেষ course সরাতে চাইলে পুরো program মুছুন।");
        if (info.Used)
            await conn.ExecuteAsync("UPDATE courses SET archived=true, name = name || ' [archived ' || substr(id::text,1,8) || ']' WHERE id=@courseId", new { courseId }, tx);
        else
            await conn.ExecuteAsync("DELETE FROM courses WHERE id=@courseId", new { courseId }, tx);
        await tx.CommitAsync();
        await cache.Invalidate("programs:v1");
        return Results.Ok(new { id = courseId, archived = info.Used, deleted = !info.Used });
    }

    static async Task<IResult> RenameProgram(Guid programId, RenameProgramReq req, NpgsqlDataSource ds, Cache cache)
    {
        var name = Clean(req.Name, "Program-এর নাম", 150);
        await using var conn = await ds.OpenConnectionAsync();
        var n = await conn.ExecuteAsync("UPDATE programs SET name=@name WHERE id=@programId AND NOT archived", new { name, programId });
        if (n == 0) throw ApiException.NotFound("Program পাওয়া যায়নি।");
        await cache.Invalidate("programs:v1");
        return Results.Ok(new { id = programId, name });
    }

    static async Task<IResult> DeleteProgram(Guid programId, NpgsqlDataSource ds, Cache cache)
    {
        await using var conn = await ds.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();
        var exists = await conn.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM programs WHERE id=@programId AND NOT archived)", new { programId }, tx);
        if (!exists) throw ApiException.NotFound("Program পাওয়া যায়নি।");
        var used = await conn.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM students WHERE program_id=@programId)", new { programId }, tx);
        if (used)
        {
            await conn.ExecuteAsync("UPDATE courses SET archived=true, name = name || ' [archived ' || substr(id::text,1,8) || ']' WHERE program_id=@programId AND NOT archived", new { programId }, tx);
            await conn.ExecuteAsync("UPDATE programs SET archived=true, name = name || ' [archived ' || substr(id::text,1,8) || ']' WHERE id=@programId", new { programId }, tx);
        }
        else
        {
            await conn.ExecuteAsync("DELETE FROM courses WHERE program_id=@programId", new { programId }, tx);
            await conn.ExecuteAsync("DELETE FROM programs WHERE id=@programId", new { programId }, tx);
        }
        await tx.CommitAsync();
        await cache.Invalidate("programs:v1");
        return Results.Ok(new { id = programId, archived = used, deleted = !used });
    }

    // ------------------------------------------------------------ students
    static async Task<StudentDetail?> LoadStudent(NpgsqlConnection conn, Guid id)
    {
        var s = await conn.QuerySingleOrDefaultAsync<StudentDetail>(@"
            SELECT s.id, s.name, s.mobile, s.program_id, pr.name AS program_name, s.branch_id, b.name AS branch_name,
                   s.discount_percent, s.total_fee, s.discount_amount, s.total_payable, s.created_at
            FROM students s JOIN programs pr ON pr.id = s.program_id JOIN branches b ON b.id = s.branch_id
            WHERE s.id = @id", new { id });
        if (s is null) return null;
        s.Courses = (await conn.QueryAsync<EnrollmentRow>(
            "SELECT course_id, course_name AS name, fee, discount, fee - discount AS payable FROM enrollments WHERE student_id=@id ORDER BY position",
            new { id })).ToList();
        s.Payments = (await conn.QueryAsync<PaymentRow>($@"
            SELECT p.id, p.receipt_no, p.amount, p.received_at, p.created_at, p.branch_id, b.name AS branch_name,
                   r.reason AS reversal_reason, r.reversed_at
            FROM payments p JOIN branches b ON b.id = p.branch_id
            LEFT JOIN payment_reversals r ON r.payment_id = p.id
            WHERE p.student_id = @id ORDER BY p.created_at DESC, p.receipt_no DESC", new { id })).ToList();
        s.TotalPaid = s.Payments.Where(p => p.ReversedAt is null).Sum(p => p.Amount);
        s.Due = s.TotalPayable - s.TotalPaid;
        return s;
    }

    static async Task<IResult> Admit(AdmitReq req, NpgsqlDataSource ds)
    {
        var name = Clean(req.Name, "Student-এর নাম", 150);
        var mobile = NormalizeMobile(req.Mobile);
        if (req.BranchId is null) throw ApiException.Bad("Branch বাছাই করুন।");
        if (req.ProgramId is null) throw ApiException.Bad("Program বাছাই করুন।");
        var ids = (req.CourseIds ?? new List<Guid>()).ToList();
        if (ids.Count == 0) throw ApiException.Bad("কমপক্ষে একটা course বাছাই করুন।");
        if (ids.Distinct().Count() != ids.Count) throw ApiException.Bad("একই course দুইবার দেওয়া হয়েছে।");
        var pct = req.DiscountPercent ?? 0m;
        if (pct < 0 || pct > 100) throw ApiException.Bad("Discount ০ থেকে ১০০ এর মধ্যে হতে হবে।");
        if (decimal.Round(pct, 2) != pct) throw ApiException.Bad("Discount-এ দশমিকের পর সর্বোচ্চ ২ ঘর দেওয়া যাবে।");

        await using var conn = await ds.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();
        var rows = (await conn.QueryAsync<CourseDto>(
            "SELECT id, name, fee FROM courses WHERE program_id=@pid AND id = ANY(@ids) AND NOT archived ORDER BY position, name",
            new { pid = req.ProgramId.Value, ids = ids.ToArray() }, tx)).ToList();
        if (rows.Count != ids.Count) throw ApiException.Rule("বাছাই করা course এই program-এর নয়, অথবা program পাওয়া যায়নি।");

        var totalFee = rows.Sum(r => r.Fee);
        var discount = RoundHalfUp(totalFee * pct / 100m);
        var payable = totalFee - discount;

        // per-course discount: differences of cumulative rounded discount, so the parts always add up to the total
        var id = Guid.NewGuid();
        long cumFee = 0, prev = 0;
        var pos = 0;
        var enrol = new List<object>();
        foreach (var r in rows)
        {
            cumFee += r.Fee;
            var cum = RoundHalfUp(cumFee * pct / 100m);
            enrol.Add(new { sid = id, cid = r.Id, cname = r.Name, fee = r.Fee, disc = cum - prev, pos = pos++ });
            prev = cum;
        }

        await conn.ExecuteAsync(@"
            INSERT INTO students(id,name,mobile,program_id,branch_id,discount_percent,total_fee,discount_amount,total_payable)
            VALUES(@id,@name,@mobile,@pid,@bid,@pct,@totalFee,@discount,@payable)",
            new { id, name, mobile, pid = req.ProgramId.Value, bid = req.BranchId.Value, pct, totalFee, discount, payable }, tx);
        await conn.ExecuteAsync(
            "INSERT INTO enrollments(student_id,course_id,course_name,fee,discount,position) VALUES(@sid,@cid,@cname,@fee,@disc,@pos)",
            enrol, tx);
        await tx.CommitAsync();
        return Results.Created($"/students/{id}", await LoadStudent(conn, id));
    }

    static async Task<IResult> ListStudents(string? search, NpgsqlDataSource ds)
    {
        string? pn = null, pm = null;
        var q = (search ?? "").Trim();
        if (q.Length > 0)
        {
            pn = "%" + EscapeLike(q) + "%";
            var digits = new string(q.Where(char.IsAsciiDigit).ToArray());
            if (digits.Length > 0) pm = "%" + digits + "%";
        }
        await using var conn = await ds.OpenConnectionAsync();
        var rows = await conn.QueryAsync<StudentListRow>($@"
            SELECT s.id, s.name, s.mobile, s.program_id, pr.name AS program_name, b.name AS branch_name, s.discount_percent,
                   s.total_payable, pd.paid AS total_paid, s.total_payable - pd.paid AS due, s.created_at
            FROM students s
            JOIN programs pr ON pr.id = s.program_id
            JOIN branches b ON b.id = s.branch_id
            CROSS JOIN LATERAL (SELECT {PaidSql} AS paid FROM payments p WHERE p.student_id = s.id AND {NotReversed}) pd
            WHERE @pn::text IS NULL OR s.name ILIKE @pn ESCAPE '\' OR (@pm::text IS NOT NULL AND s.mobile LIKE @pm)
            ORDER BY s.created_at DESC", new { pn, pm });
        return Results.Ok(rows);
    }

    static async Task<IResult> GetStudent(Guid studentId, NpgsqlDataSource ds)
    {
        await using var conn = await ds.OpenConnectionAsync();
        var s = await LoadStudent(conn, studentId);
        return s is null ? throw ApiException.NotFound("Student পাওয়া যায়নি।") : Results.Ok(s);
    }

    // ------------------------------------------------------------ payments
    static async Task<IResult> CreatePayment(Guid studentId, PaymentReq req, HttpContext ctx, NpgsqlDataSource ds)
    {
        if (req.BranchId is null) throw ApiException.Bad("Branch বাছাই করুন।");
        if (req.Amount is null || req.Amount <= 0 || req.Amount > 1_000_000_000)
            throw ApiException.Bad("টাকার অঙ্ক ১ বা তার বেশি পূর্ণ সংখ্যা হতে হবে।");
        var amount = req.Amount.Value;
        DateTime? when = string.IsNullOrWhiteSpace(req.ReceivedAt) ? null : ParseWhen(req.ReceivedAt);
        if (when is not null && when > DateTime.UtcNow) throw ApiException.Rule("টাকা নেওয়ার সময় ভবিষ্যতের হতে পারবে না।");
        var key = ctx.Request.Headers["Idempotency-Key"].ToString().Trim();
        if (key.Length > 100) throw ApiException.Bad("Idempotency-Key খুব বড়।");
        string? idem = key.Length == 0 ? null : key;
        var requestHash = idem is null
            ? null
            : IdempotencyFingerprint(studentId, req.BranchId.Value, amount, req.ReceivedAt);

        await using var conn = await ds.OpenConnectionAsync();
        await using var tx = await conn.BeginTransactionAsync();

        // 1) serialise everything that touches this student (payments + reversals) – works across app instances
        var payable = await conn.QuerySingleOrDefaultAsync<long?>(
            "SELECT total_payable FROM students WHERE id=@studentId FOR UPDATE", new { studentId }, tx);
        if (payable is null) throw ApiException.NotFound("Student পাওয়া যায়নি।");
        var paid = await PaidOf(conn, studentId, tx);
        var due = payable.Value - paid;

        // 2) retry of an already-completed request (double click / network retry) -> return the same payment
        if (idem is not null)
        {
            var existing = await conn.QuerySingleOrDefaultAsync<IdempotentPaymentRow>(
                "SELECT id, student_id, branch_id, receipt_no, amount, received_at, idempotency_request_hash FROM payments WHERE idempotency_key=@idem",
                new { idem }, tx);
            if (existing is not null)
            {
                if (!string.Equals(existing.IdempotencyRequestHash, requestHash, StringComparison.Ordinal))
                    throw ApiException.Conflict("এই Idempotency-Key অন্য payment তথ্যের জন্য ইতিমধ্যে ব্যবহার হয়েছে।");
                return Results.Ok(new PaymentOut
                {
                    Id = existing.Id,
                    StudentId = existing.StudentId,
                    BranchId = existing.BranchId,
                    ReceiptNo = existing.ReceiptNo,
                    Amount = existing.Amount,
                    ReceivedAt = existing.ReceivedAt,
                    Due = due
                });
            }
        }

        if (amount > due)
            throw ApiException.Rule(due == 0
                ? "এই student-এর কোনো due নেই, তাই আর টাকা নেওয়া যাবে না।"
                : $"Due আছে {due} টাকা। এর বেশি ({amount} টাকা) নেওয়া যাবে না।");

        // 3) take the next receipt number LAST. The branch row lock is held until commit, so numbers are handed out
        //    in commit order; any later failure rolls the counter back too -> no gaps, no duplicates.
        var rc = await conn.QuerySingleOrDefaultAsync<ReceiptRow>(
            "UPDATE branches SET last_receipt_seq = last_receipt_seq + 1 WHERE id=@bid RETURNING code, last_receipt_seq AS seq",
            new { bid = req.BranchId.Value }, tx);
        if (rc is null) throw ApiException.NotFound("Branch পাওয়া যায়নি।");

        var p = new PaymentOut
        {
            Id = Guid.NewGuid(), StudentId = studentId, BranchId = req.BranchId.Value,
            ReceiptNo = rc.Code.ToString("D3") + rc.Seq.ToString("D7"),
            Amount = amount, ReceivedAt = when ?? DateTime.UtcNow, Due = due - amount
        };
        await conn.ExecuteAsync(@"
            INSERT INTO payments(id,student_id,branch_id,receipt_no,amount,received_at,idempotency_key,idempotency_request_hash)
            VALUES(@Id,@StudentId,@BranchId,@ReceiptNo,@Amount,@ReceivedAt,@idem,@requestHash)", new
        {
            p.Id, p.StudentId, p.BranchId, p.ReceiptNo, p.Amount, p.ReceivedAt, idem, requestHash
        }, tx);
        await tx.CommitAsync();
        return Results.Created($"/students/{studentId}", p);
    }

    static async Task<IResult> Reverse(Guid paymentId, ReversalReq req, NpgsqlDataSource ds)
    {
        var reason = Clean(req.Reason, "Reverse করার কারণ", 500);
        await using var conn = await ds.OpenConnectionAsync();
        var studentId = await conn.QuerySingleOrDefaultAsync<Guid?>(
            "SELECT student_id FROM payments WHERE id=@paymentId", new { paymentId });
        if (studentId is null) throw ApiException.NotFound("Payment পাওয়া যায়নি।");

        await using var tx = await conn.BeginTransactionAsync();
        await conn.ExecuteAsync("SELECT 1 FROM students WHERE id=@sid FOR UPDATE", new { sid = studentId.Value }, tx);
        // UNIQUE(payment_id) + ON CONFLICT: a payment can be reversed once, second attempt gets 409
        var rev = await conn.QuerySingleOrDefaultAsync<ReversalOut>(@"
            WITH ins AS (
              INSERT INTO payment_reversals(id, payment_id, reason) VALUES (@id, @paymentId, @reason)
              ON CONFLICT (payment_id) DO NOTHING
              RETURNING payment_id, reason, reversed_at)
            SELECT ins.payment_id, p.receipt_no, p.amount, ins.reason, ins.reversed_at
            FROM ins JOIN payments p ON p.id = ins.payment_id",
            new { id = Guid.NewGuid(), paymentId, reason }, tx);
        if (rev is null) throw ApiException.Conflict("এই payment আগেই reverse করা হয়েছে।");
        var payable = await conn.ExecuteScalarAsync<long>("SELECT total_payable FROM students WHERE id=@sid", new { sid = studentId.Value }, tx);
        rev.Due = payable - await PaidOf(conn, studentId.Value, tx);
        await tx.CommitAsync();
        return Results.Ok(rev);
    }

    // ------------------------------------------------------------ reports
    static async Task<IResult> Collections(Guid branchId, string? date, NpgsqlDataSource ds)
    {
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            throw ApiException.Bad("তারিখ YYYY-MM-DD ফরম্যাটে দিন (যেমন 2026-12-09)।");
        var start = DhakaDayStartUtc(day);
        var end = DhakaDayStartUtc(day.AddDays(1));

        await using var conn = await ds.OpenConnectionAsync();
        var branch = await conn.QuerySingleOrDefaultAsync<BranchDto>("SELECT id, code, name FROM branches WHERE id=@branchId", new { branchId });
        if (branch is null) throw ApiException.NotFound("Branch পাওয়া যায়নি।");

        // payments count on the (Dhaka) day of received_at, whether or not they are reversed later
        var pays = (await conn.QueryAsync<CollectionPaymentRow>(@"
            SELECT p.id, p.receipt_no, p.amount, p.received_at, s.name AS student_name, s.mobile
            FROM payments p JOIN students s ON s.id = p.student_id
            WHERE p.branch_id=@branchId AND p.received_at >= @start AND p.received_at < @end
            ORDER BY p.received_at, p.receipt_no", new { branchId, start, end })).ToList();
        // reversals count on the day they were made, in the ORIGINAL payment's branch
        var revs = (await conn.QueryAsync<CollectionReversalRow>(@"
            SELECT r.payment_id, p.receipt_no, p.amount, r.reason, r.reversed_at, s.name AS student_name
            FROM payment_reversals r JOIN payments p ON p.id = r.payment_id JOIN students s ON s.id = p.student_id
            WHERE p.branch_id=@branchId AND r.reversed_at >= @start AND r.reversed_at < @end
            ORDER BY r.reversed_at", new { branchId, start, end })).ToList();

        var totalPayments = pays.Sum(p => p.Amount);
        var totalReversals = revs.Sum(r => r.Amount);
        return Results.Ok(new
        {
            branchId, branchName = branch.Name, date = day.ToString("yyyy-MM-dd"),
            paymentCount = pays.Count, totalPayments,
            reversalCount = revs.Count, totalReversals,
            net = totalPayments - totalReversals,
            payments = pays, reversals = revs
        });
    }

    // bonus: total due of students admitted at a branch, grouped by program
    static async Task<IResult> DueReport(Guid branchId, NpgsqlDataSource ds)
    {
        await using var conn = await ds.OpenConnectionAsync();
        var branch = await conn.QuerySingleOrDefaultAsync<BranchDto>("SELECT id, code, name FROM branches WHERE id=@branchId", new { branchId });
        if (branch is null) throw ApiException.NotFound("Branch পাওয়া যায়নি।");
        var rows = (await conn.QueryAsync<DueRow>($@"
            SELECT pr.id AS program_id, pr.name AS program_name, COUNT(*)::int AS student_count,
                   COALESCE(SUM(s.total_payable),0)::bigint AS total_payable,
                   COALESCE(SUM(pd.paid),0)::bigint AS total_paid
            FROM students s
            JOIN programs pr ON pr.id = s.program_id
            CROSS JOIN LATERAL (SELECT {PaidSql} AS paid FROM payments p WHERE p.student_id = s.id AND {NotReversed}) pd
            WHERE s.branch_id = @branchId
            GROUP BY pr.id, pr.name ORDER BY pr.name", new { branchId })).ToList();
        foreach (var r in rows) r.Due = r.TotalPayable - r.TotalPaid;
        return Results.Ok(new
        {
            branchId, branchName = branch.Name,
            studentCount = rows.Sum(r => r.StudentCount),
            totalPayable = rows.Sum(r => r.TotalPayable),
            totalPaid = rows.Sum(r => r.TotalPaid),
            totalDue = rows.Sum(r => r.Due),
            programs = rows
        });
    }
}
