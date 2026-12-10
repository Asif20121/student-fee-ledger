using System.Text.Json;
using StackExchange.Redis;

namespace Ledger.Api;

public class ApiException : Exception
{
    public int Status { get; }
    public ApiException(int status, string message) : base(message) { Status = status; }
    public static ApiException Bad(string m) => new(400, m);
    public static ApiException Rule(string m) => new(422, m);
    public static ApiException NotFound(string m) => new(404, m);
    public static ApiException Conflict(string m) => new(409, m);
}

// ---------- request bodies ----------
public record CreateBranchReq(string? Name);
public record CourseReq(string? Name, long? Fee);
public record CreateProgramReq(string? Name, List<CourseReq>? Courses);
public record UpdateFeeReq(long? Fee);
public record UpdateCourseReq(string? Name, long? Fee);
public record RenameProgramReq(string? Name);
public record AdmitReq(string? Name, string? Mobile, Guid? BranchId, Guid? ProgramId, List<Guid>? CourseIds, decimal? DiscountPercent);
public record PaymentReq(Guid? BranchId, long? Amount, string? ReceivedAt);
public record ReversalReq(string? Reason);

// ---------- response / row shapes ----------
public class BranchDto { public Guid Id { get; set; } public int Code { get; set; } public string Name { get; set; } = ""; }
public class CourseDelInfo { public Guid ProgramId { get; set; } public bool Used { get; set; } public int Active { get; set; } }
public class CourseDto { public Guid Id { get; set; } public string Name { get; set; } = ""; public long Fee { get; set; } }
public class ProgramDto { public Guid Id { get; set; } public string Name { get; set; } = ""; public List<CourseDto> Courses { get; set; } = new(); }
public class FlatCourseRow
{
    public Guid ProgramId { get; set; } public string ProgramName { get; set; } = "";
    public Guid CourseId { get; set; } public string CourseName { get; set; } = ""; public long Fee { get; set; }
}
public class ReceiptRow { public int Code { get; set; } public int Seq { get; set; } }

public class EnrollmentRow
{
    public Guid CourseId { get; set; } public string Name { get; set; } = "";
    public long Fee { get; set; } public long Discount { get; set; } public long Payable { get; set; }
}
public class PaymentRow
{
    public Guid Id { get; set; } public string ReceiptNo { get; set; } = "";
    public long Amount { get; set; } public DateTime ReceivedAt { get; set; } public DateTime CreatedAt { get; set; }
    public Guid BranchId { get; set; } public string BranchName { get; set; } = "";
    public string? ReversalReason { get; set; } public DateTime? ReversedAt { get; set; }
}
public class StudentDetail
{
    public Guid Id { get; set; } public string Name { get; set; } = ""; public string Mobile { get; set; } = "";
    public Guid ProgramId { get; set; } public string ProgramName { get; set; } = "";
    public Guid BranchId { get; set; } public string BranchName { get; set; } = "";
    public decimal DiscountPercent { get; set; }
    public long TotalFee { get; set; } public long DiscountAmount { get; set; } public long TotalPayable { get; set; }
    public DateTime CreatedAt { get; set; }
    public long TotalPaid { get; set; } public long Due { get; set; }
    public List<EnrollmentRow> Courses { get; set; } = new();
    public List<PaymentRow> Payments { get; set; } = new();
}
public class StudentListRow
{
    public Guid Id { get; set; } public string Name { get; set; } = ""; public string Mobile { get; set; } = "";
    public Guid ProgramId { get; set; } public string ProgramName { get; set; } = "";
    public string BranchName { get; set; } = ""; public decimal DiscountPercent { get; set; }
    public long TotalPayable { get; set; } public long TotalPaid { get; set; } public long Due { get; set; }
    public DateTime CreatedAt { get; set; }
}
public class PaymentOut
{
    public Guid Id { get; set; } public Guid StudentId { get; set; } public Guid BranchId { get; set; }
    public string ReceiptNo { get; set; } = ""; public long Amount { get; set; } public DateTime ReceivedAt { get; set; }
    public long Due { get; set; }
}
public class IdempotentPaymentRow
{
    public Guid Id { get; set; } public Guid StudentId { get; set; } public Guid BranchId { get; set; }
    public string ReceiptNo { get; set; } = ""; public long Amount { get; set; } public DateTime ReceivedAt { get; set; }
    public string IdempotencyRequestHash { get; set; } = "";
}
public class ReversalOut
{
    public Guid PaymentId { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; }
    public string Reason { get; set; } = ""; public DateTime ReversedAt { get; set; } public long Due { get; set; }
}
public class CollectionPaymentRow
{
    public Guid Id { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; }
    public DateTime ReceivedAt { get; set; } public string StudentName { get; set; } = ""; public string Mobile { get; set; } = "";
}
public class CollectionReversalRow
{
    public Guid PaymentId { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; }
    public string Reason { get; set; } = ""; public DateTime ReversedAt { get; set; } public string StudentName { get; set; } = "";
}
public class DueRow
{
    public Guid ProgramId { get; set; } public string ProgramName { get; set; } = ""; public int StudentCount { get; set; }
    public long TotalPayable { get; set; } public long TotalPaid { get; set; } public long Due { get; set; }
}

/// Redis is used only as a read cache (branches / programs lists). Postgres stays the source of truth,
/// and every Redis failure silently falls back to the database.
public sealed class Cache
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly ConnectionMultiplexer? _mux;

    public Cache(string connectionString)
    {
        try
        {
            var o = ConfigurationOptions.Parse(connectionString);
            o.AbortOnConnectFail = false;
            o.ConnectTimeout = 2000;
            o.AsyncTimeout = 1000;
            _mux = ConnectionMultiplexer.Connect(o);
        }
        catch (Exception e) { Console.Error.WriteLine($"Redis unavailable, running without cache: {e.Message}"); }
    }

    public async Task<T> GetOrSet<T>(string key, Func<Task<T>> factory, TimeSpan ttl)
    {
        try
        {
            if (_mux is { IsConnected: true })
            {
                var v = await _mux.GetDatabase().StringGetAsync(key);
                if (v.HasValue)
                {
                    var hit = JsonSerializer.Deserialize<T>((string)v!, Json);
                    if (hit is not null) return hit;
                }
            }
        }
        catch (Exception e) { Console.Error.WriteLine($"cache get failed: {e.Message}"); }

        var value = await factory();
        try
        {
            if (_mux is { IsConnected: true })
                await _mux.GetDatabase().StringSetAsync(key, JsonSerializer.Serialize(value, Json), ttl);
        }
        catch (Exception e) { Console.Error.WriteLine($"cache set failed: {e.Message}"); }
        return value;
    }

    public async Task Invalidate(params string[] keys)
    {
        try
        {
            if (_mux is { IsConnected: true })
                await _mux.GetDatabase().KeyDeleteAsync(keys.Select(k => (RedisKey)k).ToArray());
        }
        catch (Exception e) { Console.Error.WriteLine($"cache invalidate failed: {e.Message}"); }
    }
}

/// Shows the optional Idempotency-Key header on POST /students/{id}/payments in Swagger UI.
public sealed class IdempotencyHeaderFilter : Swashbuckle.AspNetCore.SwaggerGen.IOperationFilter
{
    public void Apply(Microsoft.OpenApi.Models.OpenApiOperation operation, Swashbuckle.AspNetCore.SwaggerGen.OperationFilterContext context)
    {
        var path = context.ApiDescription.RelativePath ?? "";
        if (context.ApiDescription.HttpMethod == "POST" && path.EndsWith("/payments"))
        {
            operation.Parameters ??= new List<Microsoft.OpenApi.Models.OpenApiParameter>();
            operation.Parameters.Add(new Microsoft.OpenApi.Models.OpenApiParameter
            {
                Name = "Idempotency-Key",
                In = Microsoft.OpenApi.Models.ParameterLocation.Header,
                Required = false,
                Description = "Any unique text (e.g. a UUID). Sending the same key again with the same body returns the same payment; with a different body it returns 409.",
                Schema = new Microsoft.OpenApi.Models.OpenApiSchema { Type = "string" }
            });
        }
    }
}
