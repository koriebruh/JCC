# Frontend

## Design direction (before building UI)
1. Look at references for the product type — open them with Browser Harness (logged-in sites like Mobbin) or Wigolo:
   Land-book https://land-book.com · SiteInspire https://www.siteinspire.com · One Page Love https://onepagelove.com ·
   Dribbble https://dribbble.com · Awwwards https://www.awwwards.com · 21st.dev https://21st.dev (React/shadcn components) ·
   Refero Styles https://styles.refero.design · Mobbin https://mobbin.com · Page Flows https://pageflows.com ·
   Godly https://godly.design · Lapa Ninja https://www.lapa.ninja
2. Pick a direction with `ui-ux-pro-max:ui-ux-pro-max` (style, palette, typography) and `frontend-design:frontend-design`; record it in `<dir>/STANDARDS.md` (tokens: colors, type scale, spacing, radius, motion).
3. Components: shadcn/ui via the shadcn MCP (`vercel:shadcn` skill), 21st.dev for richer blocks; no second component library.
4. States per screen with `interaction-design:map-states`: loading, empty, error, partial, success, offline, permission-denied.

## Build rules
- Design tokens (CSS variables) only — no hard-coded colors/sizes in components.
- Server data via one API client: timeout, abort on unmount/navigation, retry only idempotent GETs, typed errors mapped from problem `code`. Optimistic UI only for idempotent actions.
- Forms: schema validation shared with the API where possible; inline errors; disable double submit; send an Idempotency-Key on payment-like submits.
- Money/time/number formatting with `Intl` at render time using the user's locale; never format on the server.
- No secrets in client bundles; auth tokens in httpOnly cookies, not localStorage.
- Stack skills: see stack-map.md (React/Next/Vue).

## Quality bars (checked in /jcc:check)
- Accessibility WCAG 2.2 AA: keyboard reachable, visible focus, labels, contrast ≥ 4.5:1, no motion without reduced-motion fallback (`ecc:accessibility`, `chrome-devtools-mcp:a11y-debugging`).
- Core Web Vitals on a mid device: LCP < 2.5 s, INP < 200 ms, CLS < 0.1 (Lighthouse via chrome-devtools MCP; `chrome-devtools-mcp:debug-optimize-lcp`).
- Responsive at 360, 768, 1280 px (`ui-design:responsive-audit`); no horizontal scroll at 360.
- Visual critique of key screens (`visual-critique:critique-screen`).
- No console errors/warnings during the e2e flows.

## Gotchas
- Double submit: disable the button *and* send an Idempotency-Key; disabling alone fails on slow networks and retries.
- Client-side validation is UX, never security — the API validates everything again.
- Rendering money/dates on the server in the server's locale/time zone shows wrong values to users in WITA/WIT; format on the client with the user's zone.
- Optimistic UI on non-idempotent actions shows success for something that may fail; reserve it for idempotent actions with rollback.
- Error states that only say "Something went wrong" generate support tickets — map problem `code`s to actionable messages.
- Images without dimensions cause layout shift (CLS); third-party scripts are the usual LCP/INP killers — load them deferred.
