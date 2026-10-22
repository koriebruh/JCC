# Data formats, security, privacy

## Formats (ISO & friends)
| Data | Standard | Example |
|---|---|---|
| timestamp | RFC 3339 / ISO 8601, UTC with `Z`; DB `timestamptz` | `2026-10-22T03:15:00Z` |
| date only | ISO 8601 | `2026-10-22` |
| duration | ISO 8601 or explicit unit in the field name | `PT30S`, `timeout_ms` |
| money | integer in the currency's minor unit + ISO 4217 code (never float); exponent per currency documented in STANDARDS.md | `{ "amount": 150000, "currency": "IDR" }` = Rp150.000 if IDR exponent is set to 0 |
| country / subdivision | ISO 3166-1 alpha-2 / ISO 3166-2 | `ID`, `ID-JK` |
| language / locale | BCP 47 | `id-ID` |
| phone | E.164 | `+6281234567890` |
| email | normalized lowercase for lookup; store as entered for display | |
| ids | UUIDv7 or ULID; public ids prefixed by type | `pay_01J9Z3…` |
| JSON keys / enums | snake_case / UPPER_SNAKE | `created_at`, `PENDING` |
| booleans | `is_`/`has_` prefix | `is_active` |
Convert time zones and currency formatting only at the presentation edge. Money arithmetic with integer or decimal types; document rounding (banker's vs half-up) per currency.

## Masking (PII, PCI, secrets)
Masked centrally in the logger/serializer via a deny-list of field names and types — not ad hoc.
| Field | Rule |
|---|---|
| email | `j***@example.com` |
| phone | `+62812****7890` |
| card PAN | first 6 + last 4 only (PCI DSS); never store CVV |
| national id (NIK), bank account | last 4 |
| name, address | omit from logs |
| passwords, OTP, tokens, API keys, cookies, Authorization header | never logged, not even masked |
Same rules for traces, error responses, analytics, and LLM prompts.

## Security baseline (OWASP ASVS level 2)
- **AuthN**: OIDC/OAuth2 or a proven library; short-lived access tokens (≤ 15 min) + rotating refresh tokens; passwords hashed with argon2id (or bcrypt cost ≥ 12); MFA for admin.
- **AuthZ**: deny by default; check ownership on every resource access (IDOR is the #1 API bug); tenant id from the token, never from the request body.
- **Input**: schema validation at the edge; parameterized queries only; output encoding for HTML; reject unknown fields on writes; file uploads: type sniffing, size limit, stored outside web root.
- **Transport**: TLS 1.2+; HSTS; secure, httpOnly, sameSite cookies; CSRF protection for cookie auth; strict CORS allow-list.
- **Headers (web)**: CSP, X-Content-Type-Options, Referrer-Policy, frame-ancestors.
- **Crypto**: AES-256-GCM / libsodium; keys in a KMS/secret manager; constant-time comparison for signatures/tokens; no home-made crypto.
- **Secrets**: from env/secret manager; `.env.example` committed, `.env` gitignored; gitleaks in pre-commit and CI; rotate on leak.
- **Abuse**: rate limits on login/OTP/password reset keyed per account (see reliability.md — not per IP alone); progressive delay / CAPTCHA / step-up instead of hard lockout (lockout lets attackers lock victims out); generic auth error messages.
- **Dependencies**: lockfile committed; audit in CI; no abandoned packages for security-critical paths.
- **SSRF**: outbound URL fetches from user input go through an allow-list; block private IP ranges.

## Privacy
- Collect the minimum; document each PII field, purpose, and retention in `<dir>/ARCHITECTURE.md`.
- Encrypt sensitive columns at rest when the threat model needs it; support deletion/export if the product is subject to GDPR/UU PDP.

## Gotchas
- **IDR minor unit**: ISO 4217 lists IDR with 2 decimals, but rupiah has no sen in practice and Indonesian gateways (e.g. Midtrans, Xendit) take whole-rupiah integers. Pick the exponent per currency explicitly (IDR 0, USD 2, JPY 0, KWD 3), keep one table, and convert at each provider boundary — mixing them is a 100× bug.
- Splitting money (fees, installments, multi-merchant) loses or invents cents with naive rounding. Allocate the remainder (largest-remainder method) so parts always sum to the total; test it.
- Phone numbers in Indonesia arrive as `08…`, `628…`, `+628…`, with spaces/dashes — normalize to E.164 before uniqueness checks or OTP limits.
- JWTs can't be revoked: keep access tokens short-lived, keep a denylist (jti) for logout/compromise, rotate refresh tokens with reuse detection.
- Tokens in `localStorage` are readable by any XSS; prefer httpOnly cookies + CSRF protection for browser apps.
- CORS is a browser rule, not authorization — server-to-server callers ignore it.
- Default HTTP-client debug logging prints `Authorization` headers and bodies; make sure it's off in every environment.
- NIK, KK numbers, and full names + birth dates are personal data under UU PDP: minimize, mask, and define retention.
- Hashing PII for lookup (email, phone) with plain SHA-256 is reversible by brute force over the small input space — use a keyed HMAC with a secret pepper.
