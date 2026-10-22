# Infrastructure, tooling, CI

An infra reader should understand the whole runtime from `compose.yaml`, `.env.example`, `Makefile` and `<dir>/RUNBOOK.md` alone.

## Repo baseline (walking skeleton, milestone 0)
```
.editorconfig  .gitignore  .env.example  compose.yaml  Makefile  Dockerfile
.github/workflows/ci.yml  .github/pull_request_template.md  .github/dependabot.yml (or renovate.json)
.pre-commit-config.yaml (or lefthook.yml)   api/openapi.yaml   <dir>/
```

## Docker Compose
Every service: pinned image tag (minor or digest, never `latest`), healthcheck, resource limits, restart policy, named volumes, no secrets inline.
```yaml
name: payment
services:
  app:
    build: .
    env_file: .env
    ports: ["8080:8080"]
    depends_on:
      postgres: { condition: service_healthy }
    healthcheck: { test: ["CMD", "/app/healthcheck"], interval: 10s, timeout: 3s, retries: 5, start_period: 10s }
    deploy: { resources: { limits: { cpus: "1.0", memory: 512M }, reservations: { memory: 128M } } }
    restart: unless-stopped
    read_only: true
    security_opt: ["no-new-privileges:true"]
  postgres:
    image: postgres:18.1-alpine
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}
    healthcheck: { test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres"], interval: 5s, timeout: 3s, retries: 10 }
    deploy: { resources: { limits: { cpus: "1.0", memory: 1G } } }
    volumes: [pgdata:/var/lib/postgresql]   # Postgres 18+: mount the parent dir (PGDATA is /var/lib/postgresql/18/docker)
    restart: unless-stopped
volumes: { pgdata: {} }
```
- Size limits from measurement: start conservative, run the load test, adjust, and note the numbers in RUNBOOK.md.
- Optional tooling services behind profiles: `profiles: ["observability"]` (otel-collector, grafana/otel-lgtm), `profiles: ["tools"]` (k6, toxiproxy).

## Dockerfile
Multi-stage; pinned base; build deps not in the final image; distroless/alpine runtime; non-root `USER`; `HEALTHCHECK` or a healthcheck binary; `.dockerignore`; no secrets in layers (use build secrets).

## Makefile — single entry point (CI uses the same targets)
```make
.DEFAULT_GOAL := help
help:        ## list targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "%-14s %s\n",$$1,$$2}'
```
Standard target names: `help up down logs ps fmt fmt-check lint typecheck test test-unit test-int test-e2e cover security build migrate migrate-down seed clean`. Add each target with the feature that needs it (no stubs); `make help` lists what exists. Optional: `load` (k6), `obs-up`. `fmt` rewrites files; gates and CI use `fmt-check`.
`make up && make test` must pass on a fresh clone with only `.env` copied from `.env.example`.

## Pre-commit
format, fast lint, gitleaks, large-file check, conventional commit message check — target < ~10 s warm. Docker-based or full linters belong in `make lint` / CI, not pre-commit.

## CI (GitHub Actions)
```
on: pull_request + push to main
jobs:  lint+typecheck ─┐
       test (unit+int, services, coverage gate) ─┼─> build image ─> (main only) push image / deploy
       security (gitleaks, deps audit, SAST semgrep, trivy on image) ─┘
```
- Actions pinned to a full SHA (or at least major version) — supply chain.
- `concurrency` group cancels outdated runs; caches for deps; timeouts on every job.
- Required checks on the default branch; no merge on red; branch protection on main.
- Dependabot/Renovate weekly, grouped minor/patch; majors one at a time with a changelog read.

## Version compatibility
- Runtimes on current LTS (Node LTS, Go stable N or N-1, Python ≥ 3.12, Java LTS). Record versions in `<dir>/ARCHITECTURE.md` with their EOL dates.
- Before adding or upgrading a dependency: check its supported runtime range and peer deps (Context7 / release notes), check it's maintained (last release, open security issues), pin via lockfile.
- One version of each dependency across the repo; tool versions pinned (`.tool-versions`/`mise.toml`, `go.mod` toolchain, `packageManager` field).

## Environments & config
12-factor: config from env, validated at startup (fail fast with a clear message listing missing vars). Same image for every environment; differences only in config.

## Runbook (`<dir>/RUNBOOK.md`)
How to run locally, deploy, roll back, run/rollback migrations, replay DLQ, rotate secrets, and one section per alert.

## Gotchas
- Container memory limits vs runtimes: set `GOMEMLIMIT` (≈ 90% of the limit) for Go, `--max-old-space-size` for Node, `-XX:MaxRAMPercentage=75` for the JVM — otherwise the runtime ignores the limit and gets OOM-killed.
- CPU limits cause throttling and latency spikes for multithreaded runtimes; size `GOMAXPROCS` / worker pools to the CPU limit (e.g. `automaxprocs`).
- `deploy.resources` limits are honored by `docker compose` v2 but are only a local guide — production limits live in the real orchestrator; keep both in sync.
- Distroless/scratch images have no `curl`/`wget` for healthchecks — ship a tiny healthcheck binary or use the app's own `--healthcheck` flag.
- Tags are mutable; pin base images by digest for reproducible builds, and let the update bot bump them.
- `pg_isready` over the unix socket reports ready while init scripts still run (the server listens on the socket first); check TCP with `-h 127.0.0.1`.
- Postgres 18 images moved PGDATA to `/var/lib/postgresql/18/docker`; mounting a volume at the old `/var/lib/postgresql/data` path silently loses data on recreate — mount `/var/lib/postgresql`.
- Go: pin `go` and `toolchain` in `go.mod`; distros may set `GOTOOLCHAIN=local` (Fedora), so set `GOTOOLCHAIN=auto` in the Makefile/CI; build golangci-lint with a Go version ≥ the module's.
- `docker manifest inspect` can wrongly report missing tags; verify image tags with `docker buildx imagetools inspect`.
- `depends_on` without `condition: service_healthy` only waits for the container to start, not to be ready.
- CI caches keyed only on branch give stale dependencies; key on the lockfile hash.
- `latest` Node/Python in CI while devs run another version ⇒ "works on my machine". Pin the toolchain in one file and use it in CI.
