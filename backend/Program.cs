using System.Text.Json;
using Dapper;
using Ledger.Api;
using Npgsql;

DefaultTypeMap.MatchNamesWithUnderscores = true;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls(Environment.GetEnvironmentVariable("ASPNETCORE_URLS") ?? "http://localhost:8080");

var pg = Environment.GetEnvironmentVariable("POSTGRES_CONNECTION")
         ?? "Host=localhost;Port=5432;Database=ledger;Username=ledger;Password=ledger";
var redis = Environment.GetEnvironmentVariable("REDIS_CONNECTION") ?? "localhost:6379";
var origins = (Environment.GetEnvironmentVariable("CORS_ORIGINS") ?? "http://localhost:5173,http://localhost:4173")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

var ds = NpgsqlDataSource.Create(pg);
builder.Services.AddSingleton(ds);
builder.Services.AddSingleton(new Cache(redis));
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
{
    if (origins.Contains("*")) p.AllowAnyOrigin(); else p.WithOrigins(origins);
    p.AllowAnyHeader().AllowAnyMethod();
}));

var swaggerOn = !string.Equals(Environment.GetEnvironmentVariable("ENABLE_SWAGGER"), "false", StringComparison.OrdinalIgnoreCase);
if (swaggerOn)
{
    builder.Services.AddEndpointsApiExplorer();
    builder.Services.AddSwaggerGen(o =>
    {
        o.SwaggerDoc("v1", new Microsoft.OpenApi.Models.OpenApiInfo { Title = "Student Fee & Due Ledger API", Version = "v1" });
        o.OperationFilter<IdempotencyHeaderFilter>();
    });
}

var app = builder.Build();

// ---- schema (safe with several instances starting together: advisory lock) ----
var schema = await new StreamReader(typeof(Program).Assembly.GetManifestResourceStream("schema.sql")!).ReadToEndAsync();
for (var attempt = 1; ; attempt++)
{
    try
    {
        await using var c = await ds.OpenConnectionAsync();
        await c.ExecuteAsync("SELECT pg_advisory_lock(727001)");
        try { await c.ExecuteAsync(schema); }
        finally { await c.ExecuteAsync("SELECT pg_advisory_unlock(727001)"); }
        break;
    }
    catch (Exception e) when (attempt < 30)
    {
        Console.Error.WriteLine($"DB not ready ({e.Message}); retry {attempt}/30");
        await Task.Delay(1000);
    }
}

app.UseCors();
if (swaggerOn)
{
    app.UseSwagger();
    app.UseSwaggerUI(o => o.SwaggerEndpoint("/swagger/v1/swagger.json", "Fee Ledger API v1"));
    app.MapGet("/", () => Results.Redirect("/swagger")).ExcludeFromDescription();
}

app.Use(async (ctx, next) =>
{
    static Task Fail(HttpContext c, int status, string msg)
    {
        c.Response.StatusCode = status;
        return c.Response.WriteAsJsonAsync(new { error = msg });
    }
    try { await next(); }
    catch (ApiException e) { await Fail(ctx, e.Status, e.Message); }
    catch (BadHttpRequestException) { await Fail(ctx, 400, "পাঠানো তথ্য সঠিক নয়। সব ঘর ঠিকঠাক পূরণ করে আবার চেষ্টা করুন (টাকা পূর্ণ সংখ্যায় দিতে হবে)।"); }
    catch (PostgresException e) when (e.SqlState == "23505") { await Fail(ctx, 409, Endpoints.DescribeConflict(e.ConstraintName)); }
    catch (PostgresException e) when (e.SqlState == "23514" && (e.ConstraintName ?? "").Contains("receipt_seq"))
    { await Fail(ctx, 422, "এই branch-এর receipt নম্বরের সীমা শেষ হয়ে গেছে।"); }
    catch (PostgresException e) when (e.SqlState is "23514" or "23503")
    { await Fail(ctx, 422, "দেওয়া তথ্য গ্রহণযোগ্য নয় (branch/program/course ঠিক আছে কিনা দেখুন)।"); }
    catch (PostgresException e) when (e.SqlState is "40001" or "40P01")
    { await Fail(ctx, 503, "সার্ভার এখন ব্যস্ত, একটু পরে আবার চেষ্টা করুন।"); }
    catch (NpgsqlException e)
    { Console.Error.WriteLine(e); await Fail(ctx, 503, "ডাটাবেসের সাথে সংযোগ হচ্ছে না। একটু পরে আবার চেষ্টা করুন।"); }
    catch (Exception e)
    { Console.Error.WriteLine(e); await Fail(ctx, 500, "সার্ভারে অপ্রত্যাশিত সমস্যা হয়েছে। আবার চেষ্টা করুন।"); }
});

app.UseStatusCodePages(async c =>
{
    var r = c.HttpContext.Response;
    r.ContentType = "application/json; charset=utf-8";
    var msg = r.StatusCode switch
    {
        400 => "পাঠানো তথ্য সঠিক নয়। সব ঘর ঠিকঠাক পূরণ করে আবার চেষ্টা করুন।",
        404 => "যা খোঁজা হয়েছে তা পাওয়া যায়নি।",
        _ => "অনুরোধটি সম্পন্ন করা যায়নি।"
    };
    await r.WriteAsync(JsonSerializer.Serialize(new { error = msg }));
});

app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
Endpoints.Map(app);
app.Run();

public partial class Program;
