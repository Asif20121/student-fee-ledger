# AI Usage

## AI Tools Used

AI assistance was used to audit and improve this repository, implement code changes, add tests, expand load coverage, and update documentation.

## Development Tasks Assisted

- Reviewing the existing ASP.NET Core, React, PostgreSQL, Redis, Docker, and load-test code.
- Identifying financial and consistency risks.
- Implementing payment idempotency fingerprint validation.
- Designing PostgreSQL integration tests.
- Expanding the load-test summary and invariant checks.
- Updating API and implementation documentation.

## Mistakes or Incorrect Suggestions

No AI-generated change was accepted without review and verification. During implementation, an initial test-run dependency issue was identified: the test project did not copy required database assemblies and needed explicit package references and copy-local configuration. The test-host dependency still requires a working SDK/VS Code or Docker environment in this Windows session.

## Verification

The developer should review the final Git diff, run the backend build, run PostgreSQL integration tests, build the frontend, start Docker Compose, and execute the load test. AI assistance does not replace review of financial behavior or execution of real tests.
