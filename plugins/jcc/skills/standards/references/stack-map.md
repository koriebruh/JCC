# Stack map — which installed skills/agents/tools to use per stack

Detect the stack from manifests, then use this row in /jcc:build and /jcc:check. One reviewer per stack the diff touches (Go API + React UI = two). Skills are invoked with the Skill tool; agents (marked ⧉) are dispatched with the Agent tool.

| Stack | Patterns / testing skills | Reviewer ⧉ | Build-fix ⧉ | Null-safety & static analysis (warnings = errors) | Vuln audit | Race / fuzz / property |
|---|---|---|---|---|---|---|
| Go | `ecc:golang-patterns`, `ecc:golang-testing` | `ecc:go-reviewer` | `ecc:go-build-resolver` | `go vet`, golangci-lint (staticcheck, errcheck, nilerr, nilnil, gosec) | `govulncheck ./...` | `go test -race`, `go test -fuzz` |
| TypeScript / Node | `ecc:backend-patterns`, `ecc:nestjs-patterns`, `ecc:coding-standards` | `ecc:typescript-reviewer` | `ecc:build-error-resolver` | tsconfig `strict`, `noUncheckedIndexedAccess`; typescript-eslint `strict-type-checked` (no-floating-promises); zod at boundaries | `npm/pnpm audit` | fast-check |
| React / Next.js | `ecc:react-patterns`, `ecc:react-testing`, `vercel:nextjs`, `vercel:react-best-practices`, `ecc:frontend-patterns` | `ecc:react-reviewer` | `ecc:react-build-resolver` | same as TS + eslint react-hooks | same as TS | Playwright / `e2e` |
| Vue / Nuxt | `ecc:vue-patterns`, `ecc:nuxt4-patterns` | `ecc:vue-reviewer` | `ecc:build-error-resolver` | same as TS | same as TS | Playwright / `e2e` |
| Python (FastAPI/Django) | `ecc:python-patterns`, `ecc:python-testing`, `ecc:fastapi-patterns` / `ecc:django-patterns` | `ecc:python-reviewer`, `ecc:fastapi-reviewer` / `ecc:django-reviewer` | `ecc:django-build-resolver` (Django only) | pyright strict or `mypy --strict`, ruff, bandit | `pip-audit` | Hypothesis |
| Java / Spring | `ecc:springboot-patterns`, `ecc:springboot-tdd`, `ecc:springboot-security`, `ecc:jpa-patterns`, `ecc:java-coding-standards` | `ecc:java-reviewer` | `ecc:java-build-resolver` | Error Prone + NullAway, SpotBugs | OWASP dependency-check | jqwik |
| Kotlin | `ecc:kotlin-patterns`, `ecc:kotlin-testing`, `ecc:kotlin-ktor-patterns` | `ecc:kotlin-reviewer` | `ecc:kotlin-build-resolver` | detekt, no `!!` in prod code | OWASP dependency-check | kotest property |
| Rust | `ecc:rust-patterns`, `ecc:rust-testing` | `ecc:rust-reviewer` | `ecc:rust-build-resolver` | clippy `-D warnings` incl. `unwrap_used`, `expect_used` | `cargo audit`, `cargo deny` | proptest, `cargo fuzz` |
| PHP / Laravel | `ecc:laravel-patterns`, `ecc:laravel-tdd`, `ecc:laravel-security` | `ecc:php-reviewer` | — | PHPStan/Larastan max level | `composer audit` | — |
| C# / .NET | `ecc:dotnet-patterns`, `ecc:csharp-testing` | `ecc:csharp-reviewer` | — | `<Nullable>enable</Nullable>`, warnings as errors | `dotnet list package --vulnerable` | FsCheck |
| Flutter / Dart | `ecc:dart-flutter-patterns` | `ecc:flutter-reviewer` | `ecc:dart-build-resolver` | `dart analyze` strict | — | — |

Cross-cutting
| Concern | Use |
|---|---|
| PostgreSQL / MySQL / Redis | `ecc:postgres-patterns`, `ecc:mysql-patterns`, `ecc:redis-patterns`, `ecc:database-migrations`, `ecc:prisma-patterns`; reviewer ⧉ `ecc:database-reviewer` |
| Docker / K8s / deploy | `ecc:docker-patterns`, `ecc:kubernetes-patterns`, `ecc:deployment-patterns` |
| Vercel projects | `vercel:*` skills + Vercel MCP (deployments, runtime logs/errors) |
| Swallowed errors / null paths | ⧉ `ecc:silent-failure-hunter` |
| Test quality | ⧉ `ecc:pr-test-analyzer` |
| Type design | ⧉ `ecc:type-design-analyzer` |
| Comment quality | ⧉ `ecc:comment-analyzer` |
| Performance | ⧉ `ecc:performance-optimizer`; skill `ecc:benchmark` |
| Security | ⧉ `ecc:security-reviewer`; skills `ecc:security-review`, `/security-review`; app scans: gitleaks, trivy, semgrep (Docker fallbacks in standards) |
| Library docs & versions | Context7 MCP (`resolve-library-id` → `query-docs`) |
