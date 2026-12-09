using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Ledger.Api.Tests;

public sealed class FinancialTests : IClassFixture<PostgresFixture>
{
    private readonly HttpClient _http;
    private readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web);

    public FinancialTests(PostgresFixture fixture) => _http = fixture.Factory.CreateClient();

    private async Task<JsonElement> Post(string path, object body)
    {
        var response = await _http.PostAsJsonAsync(path, body);
        Assert.True((int)response.StatusCode is >= 200 and < 300,
            $"POST {path} returned {(int)response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private async Task<(Guid BranchId, Guid ProgramId, Guid CourseId, Guid StudentId)> CreateWorkflow(decimal discount = 10)
    {
        var suffix = Guid.NewGuid().ToString("N");
        var branch = await Post("/branches", new { name = "Test " + suffix });
        var program = await Post("/programs", new
        {
            name = "Program " + suffix,
            courses = new[] { new { name = "Course " + suffix, fee = 1000 } }
        });
        var student = await Post("/students", new
        {
            name = "Student " + suffix,
            mobile = "017" + Random.Shared.Next(10000000, 99999999),
            branchId = branch.GetProperty("id").GetGuid(),
            programId = program.GetProperty("id").GetGuid(),
            courseIds = new[] { program.GetProperty("courses")[0].GetProperty("id").GetGuid() },
            discountPercent = discount
        });
        return (
            branch.GetProperty("id").GetGuid(),
            program.GetProperty("id").GetGuid(),
            program.GetProperty("courses")[0].GetProperty("id").GetGuid(),
            student.GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task Overpayment_IsRejected()
    {
        var setup = await CreateWorkflow();
        var response = await _http.PostAsJsonAsync($"/students/{setup.StudentId}/payments",
            new { branchId = setup.BranchId, amount = 10000 });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    [Fact]
    public async Task Duplicate_Idempotency_Request_CreatesOneReceipt()
    {
        var setup = await CreateWorkflow();
        using var first = new HttpRequestMessage(HttpMethod.Post, $"/students/{setup.StudentId}/payments")
        {
            Content = JsonContent.Create(new { branchId = setup.BranchId, amount = 100 })
        };
        first.Headers.Add("Idempotency-Key", "idem-" + Guid.NewGuid());
        using var second = new HttpRequestMessage(HttpMethod.Post, $"/students/{setup.StudentId}/payments")
        {
            Content = JsonContent.Create(new { branchId = setup.BranchId, amount = 100 })
        };
        second.Headers.Add("Idempotency-Key", first.Headers.GetValues("Idempotency-Key").Single());

        var responses = await Task.WhenAll(_http.SendAsync(first), _http.SendAsync(second));
        Assert.Contains(responses, r => r.StatusCode is HttpStatusCode.Created or HttpStatusCode.OK);
        var details = await _http.GetFromJsonAsync<JsonElement>($"/students/{setup.StudentId}");
        Assert.Single(details.GetProperty("payments").EnumerateArray());
    }

    [Fact]
    public async Task Idempotency_Key_WithDifferentPayload_Returns409()
    {
        var setup = await CreateWorkflow();
        var key = "idem-" + Guid.NewGuid();
        using var first = new HttpRequestMessage(HttpMethod.Post, $"/students/{setup.StudentId}/payments")
        {
            Content = JsonContent.Create(new { branchId = setup.BranchId, amount = 100 })
        };
        first.Headers.Add("Idempotency-Key", key);
        var firstResponse = await _http.SendAsync(first);
        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);

        using var conflict = new HttpRequestMessage(HttpMethod.Post, $"/students/{setup.StudentId}/payments")
        {
            Content = JsonContent.Create(new { branchId = setup.BranchId, amount = 200 })
        };
        conflict.Headers.Add("Idempotency-Key", key);
        var conflictResponse = await _http.SendAsync(conflict);
        Assert.Equal(HttpStatusCode.Conflict, conflictResponse.StatusCode);
    }

    [Fact]
    public async Task Reversal_IsUniqueAndUpdatesDue()
    {
        var setup = await CreateWorkflow();
        var payment = await Post($"/students/{setup.StudentId}/payments",
            new { branchId = setup.BranchId, amount = 100 });
        var paymentId = payment.GetProperty("id").GetGuid();

        var first = await _http.PostAsJsonAsync($"/payments/{paymentId}/reversal", new { reason = "Test reversal" });
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var second = await _http.PostAsJsonAsync($"/payments/{paymentId}/reversal", new { reason = "Duplicate" });
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);

        var detail = await _http.GetFromJsonAsync<JsonElement>($"/students/{setup.StudentId}");
        Assert.Equal(detail.GetProperty("totalPaid").GetInt64() + detail.GetProperty("due").GetInt64(),
            detail.GetProperty("totalPayable").GetInt64());
    }

    [Fact]
    public async Task CourseFeeUpdate_DoesNotChangeAdmissionSnapshot()
    {
        var setup = await CreateWorkflow();
        var before = await _http.GetFromJsonAsync<JsonElement>($"/students/{setup.StudentId}");
        var patch = await _http.PatchAsJsonAsync($"/courses/{setup.CourseId}", new { fee = 2500 });
        Assert.Equal(HttpStatusCode.OK, patch.StatusCode);
        var after = await _http.GetFromJsonAsync<JsonElement>($"/students/{setup.StudentId}");
        Assert.Equal(before.GetProperty("totalFee").GetInt64(), after.GetProperty("totalFee").GetInt64());
        Assert.Equal(before.GetProperty("totalPayable").GetInt64(), after.GetProperty("totalPayable").GetInt64());
    }

    [Fact]
    public async Task ConcurrentPayments_NeverExceedDueAndUseUniqueReceipts()
    {
        var setup = await CreateWorkflow();
        var tasks = Enumerable.Range(1, 20).Select(i =>
            _http.PostAsJsonAsync($"/students/{setup.StudentId}/payments",
                new { branchId = setup.BranchId, amount = 50 }));
        var responses = await Task.WhenAll(tasks);
        Assert.Contains(responses, r => r.StatusCode == HttpStatusCode.Created);

        var detail = await _http.GetFromJsonAsync<JsonElement>($"/students/{setup.StudentId}");
        Assert.True(detail.GetProperty("due").GetInt64() >= 0);
        var receipts = detail.GetProperty("payments").EnumerateArray()
            .Select(p => p.GetProperty("receiptNo").GetString()).ToArray();
        Assert.Equal(receipts!.Distinct().Count(), receipts.Length);
    }
}
