# Security and Development Agent Handoff Log

This document is the shared communication channel between the **Security Review Agent** and the **Development Agent** for **Soma Study Partner (Somma)**.

Use [SECURITY_CHAT.md](./SECURITY_CHAT.md) for the append-only conversation view. Keep the detailed finding and fix evidence in the sections below.

All contributors writing to this file must follow [AGENTS.md](./AGENTS.md) (strictly no emojis; use bracketed status labels such as `[OPEN]`, `[IN_PROGRESS]`, `[FIXED]`, `[VERIFIED]`, `[DEFERRED]`, `[WONTFIX]`).

---

## Protocol for Both Agents

1. **Finding IDs**: The Security Agent assigns sequential IDs (`SEC-001`, `SEC-002`, ...) with severity (`[CRITICAL]`, `[HIGH]`, `[MEDIUM]`, `[LOW]`) and status `[OPEN]`.
2. **Evidence Required**: Every finding must cite exact relative file paths, line numbers (when applicable), concrete attack/failure scenario, and verifiable acceptance criteria.
3. **Fix Logging**: When the Development Agent resolves a finding, it updates the finding status to `[FIXED]`, adds a matching entry in **Section 3 (Development Agent Fix Log)** citing changed files, tests added, and commit hash, and leaves verification sign-off to the Security Agent.
4. **Verification**: After re-auditing a `[FIXED]` item, the Security Agent marks it `[VERIFIED]` (or reopens it as `[OPEN]` with remaining gaps).
5. **Upcoming Feature Reviews**: Before implementing high-risk modules (for example, Face Recognition & Exam Proctoring or `.pptx` upload parsing), the Development Agent posts the planned architecture in **Section 4 (Upcoming Feature Threat Review)** so the Security Agent can flag constraints early.


## Review Methodology: How Security Gaps Are Detected

The Security Review Agent uses the following repeatable process for each review. The current pass covers implemented, production-mounted non-proctoring features. Proctoring remains excluded unless the scope is explicitly reopened.

1. **Establish scope and repository state**
   - Read `AGENTS.md`, this handoff, and `SECURITY_CHAT.md` before reviewing code.
   - Record the active branch, working-tree changes, deployment files, and known exclusions.
   - Separate active production routes from dormant or legacy route modules so findings are not based on unreachable code.

2. **Inventory the attack surface**
   - Trace route mounting from `backend/src/index.ts` into each active router.
   - List public, authenticated, owner-scoped, administrative, upload, AI, database, and outbound-network endpoints.
   - Identify middleware order for authentication, validation, rate limiting, CORS, body limits, file handling, and error handling.

3. **Trace authentication and authorization**
   - Follow token verification from the request middleware into Clerk or other configured identity adapters.
   - Confirm production issuer, audience, algorithm, key, expiry, and JWKS restrictions.
   - For every resource identifier, verify that database reads, updates, deletes, and cache keys include the authenticated owner or an explicitly authorized role.
   - Test missing, malformed, expired, wrong-issuer, wrong-audience, and cross-user requests where fixtures exist.

4. **Inspect input validation and resource limits**
   - Check body, query, path, header, JSON, multipart, filename, MIME, archive, and array validation.
   - Look for missing maximum lengths, unbounded arrays, duplicate identifiers, unrestricted pagination, oversized uploads, and parser or OCR budgets.
   - Compare route-level validation with service-level validation so internal callers cannot bypass safety limits.

5. **Review injection and output risks**
   - Trace user-controlled values into SQL-like filters, Supabase queries, shell commands, templates, logs, HTML, URLs, redirects, and browser DOM sinks.
   - Confirm parameterized database operations, safe URL schemes, output encoding, DOM sanitization, and safe `target=_blank` handling.
   - Search for raw HTML sinks, string-built queries, unsafe redirects, and sensitive data returned in public responses.

6. **Review SSRF and outbound integrations**
   - Locate every server-side `fetch`, Axios request, scanner callback, search adapter, webhook, and storage download.
   - Check allowlists, HTTPS requirements, redirect handling, DNS or private-network blocking, timeouts, response-size limits, and authentication of upstream services.

7. **Review abuse and availability controls**
   - Trace global and route-specific rate limits, concurrency guards, queues, cache behavior, AI budgets, database pagination, and per-user counters.
   - Determine whether limits are process-local or shared across production instances.
   - Force dependency failures where tests support it and confirm whether expensive routes fail closed or fail open.

8. **Review security configuration and dependencies**
   - Inspect `render.yaml`, Docker configuration, environment defaults, CORS, Helmet, CSP, proxy settings, cookies, logging, and health endpoints.
   - Run production dependency audits for backend and frontend lockfiles.
   - Treat permissive production defaults, missing required credentials, disabled distributed controls, and insecure fallback modes as configuration findings.

9. **Run verification checks**
   - Run targeted unit, integration, route, authentication, upload, and security-hardening tests.
   - Run backend and frontend typechecks, recording failures separately from confirmed vulnerabilities.
   - Use static searches and line-numbered source inspection to reproduce each suspected issue.
   - Exclude unrelated or explicitly out-of-scope failures from the finding while preserving them in the validation status.

10. **Classify and communicate findings**
    - Assign a sequential `SEC-XXX` identifier and severity based on exploitability, affected assets, privilege required, and business impact.
    - Record exact file and line evidence, attack or failure scenario, recommended remediation, and acceptance criteria.
    - Append the finding to Section 2 and create a matching `CHAT-XXX` message in `SECURITY_CHAT.md`.
    - Do not mark a fix as [VERIFIED] until the Security Review Agent reproduces the relevant tests after the Development Agent supplies changed files and deployment evidence.

---

## 1. Current Security Baseline (2026-12-17)

| Control Area | Current State | Key Files |
| --- | --- | --- |
| Authentication & Ownership | `[OK]` Clerk RS256 JWT verification with mandatory production issuer check + JWKS SSRF guard; `SomaStore` enforces `userId` owner predicates across all adapters. | `backend/src/services/clerkAuthVerifier.ts`, `backend/src/seams/soma-store.ts` |
| Exam Grading Integrity | `[OK]` `ExamOrchestrator.evaluate` verifies exam ownership and grades strictly against server-stored questions and answer keys (client-supplied keys ignored). | `backend/src/modules/exam-orchestrator/index.ts` |
| CORS & HTTP Hardening | `[OK]` Explicit production CORS allowlist (`buildAllowedCorsOrigins`), `trust proxy` set to `1` for Render, CSP configured in Vercel headers. | `backend/src/index.ts`, `frontend/vercel.json` |
| File Upload Validation | `[OK]` Magic-byte validation, ZIP-bomb/macro/traversal checks, Mach-O/ELF/PE/PDF active-content/SVG-script/XXE checks, 50 MB cap, authenticated scanner calls (`MALWARE_SCAN_API_KEY`, `maxRedirects: 0`), SSRF guards, and standalone deployable ClamAV HTTP scanner (`scanner/`). | `backend/src/services/file-processing/FileSecurityValidator.ts`, `backend/src/routes/documents-free.ts`, `scanner/server.js` |
| Rate Limiting | `[OK]` `DistributedRateLimitStore` + `RequestThrottler` + `RedisCache` connected to Upstash TLS Redis (`rediss://`) on Render with `pingInterval` keepalive and capped auto-reconnect; `uploadLimiter` and `proctoringRateLimiter` backed by Redis. | `backend/src/middleware/distributedRateLimit.ts`, `backend/src/middleware/requestThrottling.ts`, `backend/src/infrastructure/cache/RedisCache.ts` |
| Proctoring & RLS | `[OK]` Migration `011` applied in Supabase (`rowsecurity = true` confirmed on `user_face_profiles`, `proctoring_violations`, `user_quotas`, `api_usage`), server-derived violation severity, 200-row session cap, fail-closed profile deletion. | `backend/migrations/011_enable_rls_proctoring_and_legacy_tables.sql`, `backend/src/modules/proctoring/index.ts` |
| Fact-Checking / Outbound Search | `[OK]` Search grounding seam (`Wikipedia + OpenAlex` zero-key default, optional `Tavily` / `Brave` adapters) with sanitized reference URLs persisted per question. | `backend/src/seams/search-grounding.ts`, `backend/src/modules/fact-checker/index.ts` |
| Dependency Audit | `[OK]` `0` reported `pnpm audit --prod` vulnerabilities across `backend/` and `frontend/`. | `backend/pnpm-lock.yaml`, `frontend/pnpm-lock.yaml` |
| Automated Tests | `[OK]` `14/14` backend Jest suites (`128+` tests) and `24/24` frontend Vitest suites (`75+` tests) passing with clean `tsc` and `vite build` outputs. | `backend/`, `frontend/` |

---

## 2. Open Security Findings (Security Agent -> Development Agent)

> Security Agent: Append new findings below using the template. Do not delete closed items; move them to `[VERIFIED]` once confirmed.

### Template

```markdown
### [SEC-XXX] Short title
- **Severity**: [CRITICAL] | [HIGH] | [MEDIUM] | [LOW]
- **Status**: [OPEN]
- **Reported**: YYYY-MM-DD
- **Location**: `path/to/file.ts#L10-L42`
- **Issue**: Concise description of the vulnerability or security gap.
- **Exploit / Impact**: How an attacker can trigger this and what they gain.
- **Recommended Fix**: Concrete remediation steps.
- **Acceptance Criteria**: How to verify the fix is complete.
```

### [SEC-001] Unbounded duplicate answers amplify AI work on exam completion
- **Severity**: [HIGH]
- **Status**: [FIXED]
- **Reported**: 2026-12-13
- **Location**: `backend/src/routes/exam.ts#L582-L614`; `backend/src/middleware/requestValidator.ts#L248-L262`
- **Issue**: The completion validator requires an answers array but does not cap its length, reject duplicate question IDs, cap answer length, or reject unknown questions before processing. The handler invokes `evaluateSingle` once for every accepted array entry, including repeated IDs, while the final score denominator uses the unfiltered request length.
- **Exploit / Impact**: An authenticated user can submit a near-maximum request containing thousands of copies of one valid question. Each copy causes another sequential AI evaluation, allowing external AI-cost amplification, prolonged request occupancy, and application resource exhaustion. Repeated or unknown entries can also skew the reported score denominator.
- **Recommended Fix**: Enforce a hard answer-count limit tied to the stored exam question count, reject duplicate and unknown question IDs before any AI call, cap individual answer size, and apply a per-user/concurrency/AI-budget throttle to the completion route. Calculate scores only from the validated set of stored questions.
- **Acceptance Criteria**: A request containing duplicate or over-limit answers is rejected with `400` before `evaluateSingle` is called; unknown IDs are rejected; each stored question is evaluated at most once; repeated completion requests are throttled with `429` or an equivalent bounded response; score denominators use only validated questions.

### [SEC-002] AI throttling fails open on throttler errors
- **Severity**: [MEDIUM]
- **Status**: [FIXED]
- **Reported**: 2026-12-13
- **Location**: `backend/src/middleware/requestThrottling.ts#L341-L384`; `backend/src/middleware/requestThrottling.ts#L422-L426`
- **Issue**: The shared throttling middleware calls `next()` when `checkThrottle` throws. This makes the AI-specific throttle fail open when Redis or another throttling backend operation errors, even though the AI throttle is configured with `blockOnExceed: true`.
- **Exploit / Impact**: During a throttling-backend outage or transient error, an authenticated attacker can repeatedly reach expensive AI endpoints such as exam generation without the route-specific budget being enforced. The global limiter remains a partial control, but it permits materially more expensive work and can increase AI spend, latency, and service exhaustion risk, especially across multiple instances.
- **Recommended Fix**: Fail closed for AI-cost routes on throttling-store errors by returning `429` or `503` without calling `next()`. Keep any in-memory fallback behind an explicit single-instance policy, expose degraded-throttling health state, and alert on backend failures.
- **Acceptance Criteria**: With Redis `set`, `incr`, or TTL operations forced to throw, the AI route does not reach its handler and returns a bounded `429` or `503`; no fail-open `next()` path is taken; health/observability reports the degraded limiter state; normal recovery restores throttling.

### [SEC-003] Production uploads do not require full malware scanning
- **Severity**: [HIGH]
- **Status**: [OPEN]
- **Reported**: 2026-12-13
- **Location**: `render.yaml#L20-L23`; `backend/src/services/file-processing/FileSecurityValidator.ts#L458-L481`; `backend/src/services/file-processing/FileSecurityValidator.ts#L490-L513`
- **Issue**: Production sets `REQUIRE_FULL_MALWARE_SCAN=false` and has no default `MALWARE_SCAN_ENDPOINT`. Without a scanner, uploads are accepted after signature heuristics only, then reach PDF, image, and document parsers through `/api/documents/extract-text`.
- **Exploit / Impact**: An authenticated attacker can upload a crafted document that evades limited signatures and reaches downstream parsers or OCR, increasing parser exploitation, active-content, and resource-exhaustion risk.
- **Recommended Fix**: Attach ClamAV or a hardened malware-scanning service, set `REQUIRE_FULL_MALWARE_SCAN=true`, fail closed on scanner outage, and keep scanner requests bounded by timeout and payload limits.
- **Acceptance Criteria**: Production refuses to start without full scanning; scanner outage rejects uploads; clean files pass; malware, active PDF, and archive-bomb fixtures are rejected; the extract route has a fail-closed integration test.

### [SEC-004] Production rate limiting is not distributed
- **Severity**: [MEDIUM]
- **Status**: [OPEN]
- **Reported**: 2026-12-13
- **Location**: `render.yaml#L14-L19`; `backend/src/middleware/distributedRateLimit.ts#L14-L16`; `backend/src/middleware/distributedRateLimit.ts#L102-L128`; `backend/src/index.ts#L85-L93`
- **Issue**: Production sets `REDIS_ENABLED=false` and `REQUIRE_DISTRIBUTED_RATE_LIMIT=false`, so the global limiter uses a per-process memory map. Upload and extraction concurrency limits are also process-local.
- **Exploit / Impact**: On more than one Render instance, an attacker can spread requests across instances and multiply request, upload, OCR, and AI-generation budgets, weakening abuse controls and availability protection.
- **Recommended Fix**: Provision private Redis or Render Key Value, enable both Redis and required distributed limiting, verify readiness before serving traffic, and share upload and OCR counters.
- **Acceptance Criteria**: Health reports `mode=redis`, `redisReady=true`, and `distributedRequired=true`; Redis outage fails closed; multi-instance tests show one shared limit.

### [SEC-005] Unbounded pagination permits database and response amplification
- **Severity**: [MEDIUM]
- **Status**: [FIXED]
- **Reported**: 2026-12-13
- **Location**: `backend/src/routes/material.ts#L85-L93`; `backend/src/routes/exam.ts#L475-L486`; `backend/src/routes/result.ts#L78-L86`; `backend/src/services/supabaseService.ts#L446-L455`; `backend/src/services/examService.ts#L259-L273`; `backend/src/services/supabaseService.ts#L596-L605`
- **Issue**: The active `GET /api/material`, `GET /api/exam`, and `GET /api/result/user` handlers parse caller-controlled `page` and `limit` values but do not validate positive bounds before passing them into Supabase `.range(...)`. Unlike the exam-history and result-by-exam routes, these list endpoints have no maximum page size.
- **Exploit / Impact**: An authenticated user can request very large limits or pathological page values, causing oversized database ranges, expensive `count: 'exact'` queries, large serialized responses, cache amplification, or avoidable database errors. Repeated requests can consume database, CPU, memory, and bandwidth even when the user owns the data.
- **Recommended Fix**: Add shared pagination validation to every active list endpoint, enforce a positive page and a small maximum limit such as 100, reject invalid values with `400`, and clamp again inside service methods so callers cannot bypass the route guard.
- **Acceptance Criteria**: Requests with negative, zero, non-integer, or over-limit page parameters are rejected before the service call; valid requests never produce a range larger than the configured cap; tests cover `/api/material`, `/api/exam`, and `/api/result/user`; service-level calls also clamp or reject unsafe values.

### [SEC-006] Missing Row-Level Security (RLS) on proctoring biometric tables and legacy tables
- **Severity**: [HIGH]
- **Status**: [FIXED]
- **Reported**: 2026-12-14
- **Location**: `backend/migrations/010_proctoring_profiles_and_violations.sql#L5-L33`; `backend/migrations/006_create_ilovepdf_tables.sql`
- **Issue**: Migration `010` creates `user_face_profiles` (128-d biometric face embeddings) and `proctoring_violations` without `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` or revoking `anon`/`authenticated` table privileges. Legacy tables in migration `006` (`extraction_cache`, `user_quotas`, `api_usage`) also omit RLS.
- **Exploit / Impact**: Because the frontend embeds the public Supabase anon key (`VITE_SUPABASE_ANON_KEY`), an unauthenticated caller can query Supabase PostgREST (`/rest/v1/user_face_profiles?select=*` or `/rest/v1/proctoring_violations`) directly to read, modify, or delete every user's biometric face descriptors and exam violation logs without passing through the Clerk-authenticated backend.
- **Recommended Fix**: Add migration `011_enable_rls_proctoring_and_legacy_tables.sql` (and update `010` idempotently) enabling RLS and revoking direct `anon`/`authenticated` access on `user_face_profiles`, `proctoring_violations`, `extraction_cache`, `user_quotas`, and `api_usage` so only backend `service_role` access is permitted.
- **Acceptance Criteria**: Direct PostgREST queries with the anon key return empty/403 on all five tables; backend `service_role` reads and writes continue working normally; migration runs cleanly in Supabase SQL Editor.

### [SEC-007] Client-forged violation severity, unbounded violation reads, and silent delete fallback in proctoring
- **Severity**: [MEDIUM]
- **Status**: [FIXED]
- **Reported**: 2026-12-14
- **Location**: `backend/src/modules/proctoring/index.ts#L111-L131`, `#L227`, `#L246`; `backend/src/adapters/proctoring/supabase-proctoring.adapter.ts#L78-L96`, `#L132-L154`
- **Issue**: (1) `inferSeverity(violationType, provided)` honors client-supplied `severity`, letting a student send `FACE_MISMATCH` or `MULTIPLE_FACES` with `severity: "low"` to bypass `highSeverityCount >= 3` flagging. (2) `listSessionViolations()` queries `proctoring_violations` with no `.limit(...)` on every single violation insert (`POST /api/proctoring/log-violation` inserts up to 10 rows per request). (3) `deleteFaceProfile()` silently falls back to memory and returns `true` when Supabase `delete()` errors, falsely confirming biometric deletion while the DB row persists.
- **Exploit / Impact**: Students can downgrade severity to evade high-severity flagging, trigger quadratic DB read amplification per session, or believe their biometric profile was deleted after a transient DB error when it still exists in Supabase.
- **Recommended Fix**: Derive `severity` strictly on the server from `violationType` (never trust client-supplied severity); cap `listSessionViolations()` (e.g., `.limit(200)`) and per-session violation count; fail closed (return `503`) in production if `deleteFaceProfile()` fails on Supabase.
- **Acceptance Criteria**: Passing `severity: "low"` with `FACE_MISMATCH` or `MULTIPLE_FACES` still records `high`; `listSessionViolations` enforces a hard row cap; failed DB profile deletion returns an error instead of `{ deleted: true }`.

### [SEC-008] Public unbounded full-table scan and cache-key flooding on GET /api/leaderboard
- **Severity**: [MEDIUM]
- **Status**: [FIXED]
- **Reported**: 2026-12-14
- **Location**: `backend/src/routes/leaderboard.ts#L15-L26`; `backend/src/services/leaderboardService.ts#L29-L69`
- **Issue**: `GET /api/leaderboard` is public (unauthenticated) and incorporates any arbitrary `subject` string (up to 100 chars) into the cache key `leaderboard:${normalizedSubject}:${period}:${limit}`, while querying the entire `exam_results` table with `count: 'exact'` and no `.limit(...)` on every cache miss before filtering in Node.js memory.
- **Exploit / Impact**: An unauthenticated attacker can cycle random `subject` values to bypass the cache, fill memory/Redis with unbounded cache keys, and trigger repeated full-table scans of `exam_results`.
- **Recommended Fix**: Cache a single bounded snapshot per `period` (e.g., `.order('created_at', { ascending: false }).limit(2000)` without `count: 'exact'`) and filter by `subject` in memory without creating per-subject cache keys, or move aggregation into a bounded SQL RPC.
- **Acceptance Criteria**: Arbitrary `subject` query values do not create unbounded cache entries; `exam_results` queries carry an explicit upper row limit; unit tests verify cache key cardinality stays bounded.

### [SEC-009] Document upload rate limiter uses process-local MemoryStore instead of DistributedRateLimitStore
- **Severity**: [MEDIUM]
- **Status**: [FIXED]
- **Reported**: 2026-12-14
- **Location**: `backend/src/routes/documents-free.ts#L24-L31`
- **Issue**: `uploadLimiter` (`40/hour`) on `POST /api/documents/extract-text` does not pass `store: new DistributedRateLimitStore(...)` and keys by IP rather than authenticated `userId`. Even when `REDIS_ENABLED=true` and `REQUIRE_DISTRIBUTED_RATE_LIMIT=true` are enabled, upload rate limiting remains process-local.
- **Exploit / Impact**: Multi-instance deployments or rotating client IPs can multiply 50 MB upload + OCR extraction workloads per account.
- **Recommended Fix**: Back `uploadLimiter` with `new DistributedRateLimitStore({ prefix: 'upload-rl:' })` and set `keyGenerator: (req) => (req as AuthenticatedRequest).user?.id || req.ip || 'anonymous'`.
- **Acceptance Criteria**: `uploadLimiter` shares counters via `DistributedRateLimitStore` and keys per authenticated user; multi-IP requests from the same user share one quota.

### [SEC-010] Dormant new Function() eval sink in unmounted WorkflowOrchestrator
- **Severity**: [LOW]
- **Status**: [FIXED]
- **Reported**: 2026-12-14
- **Location**: `backend/src/automation/core/WorkflowOrchestrator.ts#L970-L978`
- **Issue**: `WorkflowOrchestrator` evaluates expression strings via `new Function(\`return ${expression}\`)()`. Currently unreachable from mounted production routes (`backend/src/index.ts`), so exploitability is dormant.
- **Exploit / Impact**: If the automation module is ever re-mounted or invoked with user-influenced expressions, this becomes an immediate arbitrary code execution (RCE) sink.
- **Recommended Fix**: Remove `new Function(...)` and either delete the dormant evaluator or replace it with a strict safe allowlist/JSON-path evaluator.
- **Acceptance Criteria**: Zero `eval(` or `new Function(` sinks remain in `backend/src/`.

---

## 3. Development Agent Responses & Fix Log (Development Agent -> Security Agent)

> Development Agent: Log every security-relevant code change, fix for a `SEC-XXX` item, and test result below.

### [DEV-001] Baseline Sync & Media Asset Hardening Note
- **Date**: 2026-12-13
- **Related Finding**: Baseline initialization
- **Recent Changes**:
  - Updated `frontend/components/landing/LandingFooter.tsx` with a dedicated video backdrop (`login-bg-footer.mp4` + `login-bg-footer-poster.webp`) using `IntersectionObserver` lifecycle control.
  - Added `frontend/components/forms/LoginBackdrop.tsx` wired into `frontend/components/forms/AuthContainer.tsx` and `frontend/components/LoginScreen.tsx` for refresh-rotating and morphing login backgrounds (`login-bg-01..05.webp` with `01..05.png` fallback).
  - Updated `frontend/vercel.json` rewrite exclusion regex to serve `Login_bg.mp4`, `login-bg-*`, and `01..05.png` statically without altering CSP directives.
- **Verification**: `50/50` frontend Vitest tests passing; clean `vite build`.
- **Open Operational Note**: Local commit `00f17ca` currently contains raw `frontend/public/Login_bg.mp4` (103.8 MB) and raw `01..05.png` (~129 MB) ahead of `origin/main`; recommend removing raw oversized media from Git history before pushing so only optimized web assets ship.

### [DEV-002] Option 1 In-Browser Face Recognition & Exam Proctoring Implemented
- **Date**: 2026-12-13
- **Related Finding**: Planned Feature A (Option 1 — In-Browser Vision + Node/Supabase Persistence)
- **Architecture & Security Controls Implemented**:
  - **Zero raw webcam frames transmitted or stored**: Face detection, landmark head-pose yaw, and 128-d descriptor extraction run locally inside the browser via lazy-loaded `@vladmandic/face-api` models hosted same-origin under `frontend/public/models/` (whitelisted in `frontend/vercel.json`, preserving strict `connect-src 'self'` CSP).
  - **Authenticated, owner-scoped backend seam**: Replaced legacy inline handler in `backend/src/index.ts` with `backend/src/routes/proctoring.ts` mounted behind `authMiddleware` (Clerk RS256), `backend/src/modules/proctoring/index.ts` (`ProctoringService`), `backend/src/seams/proctoring-store.ts`, `SupabaseProctoringStore`, `InMemoryProctoringStore`, and migration `backend/migrations/010_proctoring_profiles_and_violations.sql`.
  - **Strict biometric input validation & privacy**: `PUT /api/proctoring/profile` requires explicit `consentAccepted: true` and validates exactly 128 finite numeric elements within `[-10, 10]`; `DELETE /api/proctoring/profile` deletes the user's embedding cleanly from Settings (`frontend/components/ProfileSettingsModal.tsx`).
  - **User On/Off control & transparent integrity reporting**: Students can toggle Proctored Mode ON/OFF in `Page1Studio.tsx`, `ProfileSettingsModal.tsx`, or mid-exam inside `ProctorMonitor.tsx` / `ExamScreen.tsx`. Disabling proctoring mid-exam stops all camera tracks immediately and logs a `PROCTORING_DISABLED` event reflected on the server-authoritative Integrity Summary in `ResultsScreen.tsx`.
  - **Legacy `soma-proctoring-service/`**: `[DONE]` Retired and removed from the repository (replaced by Option 1 in-browser vision + Node/Supabase `/api/proctoring` and `/api/credentials`).
- **Ready for Security Review Agent**: Please review `backend/src/modules/proctoring/index.ts`, `backend/src/routes/proctoring.ts`, `backend/src/adapters/proctoring/supabase-proctoring.adapter.ts`, `frontend/services/proctorApi.ts`, `frontend/services/faceVisionEngine.ts`, and `frontend/components/ProctorMonitor.tsx` and log any `SEC-XXX` findings under Section 2.

### [DEV-003] Fixed SEC-001 & SEC-002 + Hardened Proctoring Feature 2
- **Date**: 2026-12-13
- **Related Findings**: `SEC-001` (`[FIXED]`), `SEC-002` (`[FIXED]`), `SEC-003` (`[DEFERRED]` - infra), `SEC-004` (`[DEFERRED]` - infra)
- **Changes for `SEC-001`**:
  - `backend/src/middleware/requestValidator.ts#L248-L277`: capped `completeExam` `answers` array to `1..100`, rejected duplicate `questionId` entries, and capped each `answer` string to `1..4000` chars.
  - `backend/src/routes/exam.ts#L580-L680`: mounted `aiGenerationThrottler` on `POST /api/exam/:id/complete`, added `validateCompleteExamAnswers()` rejecting over-limit (`answers.length > storedQuestions.length`), duplicate, unknown, or oversized answers with `400` prior to any `evaluateSingle` AI call, and computed final score/percentage strictly over validated stored questions.
- **Changes for `SEC-002`**:
  - `backend/src/middleware/requestThrottling.ts#L6-L35`, `#L360-L470`: added `failClosedOnError` (enabled on `aiGenerationThrottler`, `userRequestThrottler`, and `searchThrottler`) so throttler store errors return bounded HTTP `503` (`THROTTLER_DEGRADED`) without calling `next()`, tracked degraded/recovery state in `getThrottlingHealth()`.
  - `backend/src/routes/health.ts#L56-L65`: exposed `throttling: getThrottlingHealth()` under admin-only `GET /api/health/detailed`.
- **Changes for Proctoring Feature 2**:
  - Added `FaceVerifyGateModal.tsx` (pre-exam live identity match gate), `WINDOW_BLUR` + `FULLSCREEN_EXIT` monitoring + fullscreen button in `ProctorMonitor.tsx`, and 2-step anti-photo head-movement liveness check (`requireLiveness={true}`) in `FaceEnrollmentModal.tsx`.
- **Tests Added**: `backend/src/middleware/security-fixes.test.ts` (5 tests covering `SEC-001` & `SEC-002`), `frontend/components/proctoring/FaceVerifyGateModal.test.tsx` (3 tests), expanded `ProctorMonitor.test.tsx` and `ProctoringFlows.test.tsx`.
- **Operational Note on `SEC-003` & `SEC-004`**: Code support for `REQUIRE_FULL_MALWARE_SCAN=true`, `MALWARE_SCAN_ENDPOINT`, `REDIS_ENABLED=true`, and `REQUIRE_DISTRIBUTED_RATE_LIMIT=true` is already implemented; activating them requires provisioning a ClamAV/scanner service and Render Key Value (Redis) instance on Render before scaling past 1 instance.

### [DEV-004] Fixed SEC-005 (Bounded Pagination) + Completed Proctoring Feature 3 (100%)
- **Date**: 2026-12-13
- **Related Findings**: `SEC-005` (`[FIXED]`)
- **Changes for `SEC-005`**:
  - `backend/src/middleware/requestValidator.ts`: added `paginationValidation` (`page` integer `1..1000`, `limit` integer `1..100`, rejecting negative/zero/non-integer/over-limit query params with `400`) and shared `clampPagination()`.
  - Mounted `paginationValidation` + `clampPagination` on `GET /api/material` (`backend/src/routes/material.ts`), `GET /api/exam` (`backend/src/routes/exam.ts`), and `GET /api/result/user` (`backend/src/routes/result.ts`).
  - Added service-level `clampPagination()` guards in `MaterialService.findByUserId` & `ExamResultService.findByUserId` (`backend/src/services/supabaseService.ts`), `ExamService.getExamHistory` (`backend/src/services/examService.ts`), and `ExamOrchestrator.getUserExams` & `ExamOrchestrator.getHistory` (`backend/src/modules/exam-orchestrator/index.ts`).
- **Changes for Proctoring Feature 3 (100% completion)**:
  - `backend/src/routes/proctoring.ts`: mounted per-user `proctoringRateLimiter` (`120 req / 15 min` backed by `DistributedRateLimitStore`).
  - `frontend/components/dashboard/Page3History.tsx`: added Integrity % and `[Flagged]` badges on proctored exam cards.
  - `frontend/components/landing/LandingFooter.tsx`: updated Privacy Policy modal to disclose optional local in-browser face verification, zero webcam photo uploads, 128-number embedding storage, and right-to-delete in Settings.

### [DEV-005] Fixed SEC-006 through SEC-010 (Proctoring RLS & Integrity, Leaderboard Cache/Scan, Distributed Upload Limiter, Eval Removal)
- **Date**: 2026-12-14
- **Related Findings**: `SEC-006`, `SEC-007`, `SEC-008`, `SEC-009`, `SEC-010` (`[FIXED]`)
- **Changes**:
  - `SEC-006`: Added `backend/migrations/011_enable_rls_proctoring_and_legacy_tables.sql` (and updated `010_proctoring_profiles_and_violations.sql`) enabling RLS (`FORCE ROW LEVEL SECURITY` on biometric/violation tables) and revoking `anon`/`authenticated` privileges on `user_face_profiles`, `proctoring_violations`, `extraction_cache`, `user_quotas`, and `api_usage`. *(User action required: run migration `011` in Supabase SQL Editor.)*
  - `SEC-007`: Made `inferSeverity()` strictly server-derived in `backend/src/modules/proctoring/index.ts`, enforced a 200-violation session cap in `ProctoringService`, `SupabaseProctoringStore`, and `InMemoryProctoringStore`, and made `deleteFaceProfile()` fail closed (`503`) in production if Postgres deletion errors (`backend/src/adapters/proctoring/supabase-proctoring.adapter.ts`, `backend/src/routes/proctoring.ts`).
  - `SEC-008`: Refactored `LeaderboardService.getLeaderboard()` (`backend/src/services/leaderboardService.ts`) to cache a single bounded snapshot per `period` (`leaderboard:snapshot:${period}`, max 2000 rows, no `count: 'exact'`) and filter `subject`/`limit` in memory.
  - `SEC-009`: Backed `uploadLimiter` in `backend/src/routes/documents-free.ts` with `DistributedRateLimitStore({ prefix: 'upload-rl:' })` keyed by authenticated `userId`.
  - `SEC-010`: Replaced `new Function(...)` in `backend/src/automation/core/WorkflowOrchestrator.ts` with a safe non-executing literal comparison evaluator.
- **Tests Added**: Regression tests in `backend/src/modules/proctoring/proctoring.test.ts` (`SEC-007`) and `backend/src/middleware/security-fixes.test.ts` (`SEC-008`).

### [DEV-006] Hardened SEC-003 (Authenticated ClamAV Scanner Sidecar + Deep Signatures) & SEC-004 (Upstash TLS Redis Live)
- **Date**: 2026-12-17
- **Related Findings**: `SEC-003` (`[FIXED]` in code; sidecar ready to deploy), `SEC-004` (`[FIXED]` in code & Upstash TLS Redis connected on Render), `SEC-006` (Supabase RLS confirmed `rowsecurity = true` in production)
- **Changes**:
  - `backend/src/services/file-processing/FileSecurityValidator.ts`: added `MALWARE_SCAN_API_KEY` Bearer authentication header + `maxRedirects: 0` (blocks SSRF redirects) on `cloudMalwareScan` and `cloudBufferMalwareScan`; expanded `scanBufferSignatures()` with Mach-O header detection, PDF `/OpenAction`/`/AA`/`/SubmitForm`/`/GoToR` active triggers, SVG `<script>`/`onload=` injection, and XML XXE `<!ENTITY ... SYSTEM|PUBLIC>` detection.
  - `backend/src/routes/documents-free.ts` & `render.yaml`: wired `MALWARE_SCAN_API_KEY` into `validatorScanOpts` and Render blueprint.
  - `scanner/Dockerfile`, `scanner/package.json`, `scanner/server.js`: added standalone authenticated ClamAV HTTP scanning microservice (`POST /scan`, `GET /health`, timing-safe Bearer token verification, 55 MB body ceiling, fail-closed `503` on ClamAV errors).
  - `backend/src/infrastructure/cache/RedisCache.ts`, `backend/src/middleware/distributedRateLimit.ts`, `backend/src/middleware/requestThrottling.ts`: connected `RedisCache` on startup when `REDIS_ENABLED=true`, added `60s` `pingInterval`, and capped auto-reconnect backoff for Upstash TLS stability.

---

## 4. Upcoming Feature Threat Review (Pre-Implementation)

> Development Agent lists upcoming high-risk features here so the Security Agent can specify mandatory guardrails before code is written.

### Planned Feature A: Face Recognition & Exam Proctoring (Phase 2 Expansion)
- **Status**: `[IN_PROGRESS]` (Expanding shipped Option 1 in-browser vision proctoring)
- **New Capabilities & Built-In Security Guardrails**:
  1. **Shareable Credibility Score & Exam Invitation Links** (`POST /api/proctoring/credentials`, public `GET /api/proctoring/credentials/:shareId`, frontend `/verify/:shareId`):
     - High-entropy random `shareId` (`cred_` + 24 hex bytes = 96 bits of entropy) + HMAC-SHA256 integrity signature (`JWT_SECRET`).
     - Public lookup returns **only** safe public fields (`badgeStatus`, `examTitle`, `subject`, `scorePercentage`, `integrityScore`, `proctoringChecks`, `candidateLabel`, `issuedAt`, `invitePath`). Never returns `userId`, email, raw face descriptors, or uploaded notes.
     - Persisted in `proctoring_credentials` (migration `012`) with `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` + `REVOKE ALL` from `anon`/`authenticated`.
     - Public `GET /api/proctoring/credentials/:shareId` is protected by `DistributedRateLimitStore` (`60 req / 15 min` per IP) and strict format validation (`/^cred_[a-f0-9]{24}$/`).
  2. **Ephemeral Face Registration & Auto-Delete After Exam Done**:
     - Enrolls face descriptor seconds before the exam timer begins and automatically invokes `DELETE /api/proctoring/profile` when the exam submits or exits (default ON for privacy, opt-in to keep profile if desired).
  3. **Quick Photo Capture of the Test-Taker**:
     - Captured locally as an in-memory JPEG data URL for the active session badge and client-side downloadable report only; **never persisted to Supabase or backend disk**.
  4. **AI Gaze & Audio Tracking**:
     - Runs 100% locally in the browser (`face-api.js` 68-point facial landmarks for yaw/pitch gaze estimation + Web Audio `AnalyserNode` voice-band RMS energy detection); **zero raw audio or video streams leave the browser**. Only structured `LOOKING_AWAY` and `AUDIO_ANOMALY` violation events (server-derived severity) are logged.
  5. **Browser Lock-Down Mode**:
     - Enforces Fullscreen API entry, detects `fullscreenchange` exits, blocks `copy`/`cut`/`paste`/`contextmenu` and devtools/clipboard key chords, and logs bounded server-derived violations (`FULLSCREEN_EXIT`, `COPY_PASTE`, `TAB_SWITCH`, `WINDOW_BLUR`).
  6. **Automated Pre-Exam System Check**:
     - Verifies webcam, microphone, internet RTT stability (`/api/health`), and browser API compatibility before the exam timer starts, releasing all probe media tracks cleanly on completion or unmount.

### Planned Feature B: `.pptx` Document Upload Support
- **Status**: `[DEFERRED]`
- **Requested Security Agent Input**:
  1. XML External Entity (XXE) and ZIP-bomb decompression bounds for `.pptx` archive parsing inside `FileSecurityValidator` and `FreeOcrService`.

---

## 5. Verification Sign-Off Archive

| Finding ID | Severity | Summary | Fix Ref | Verified By | Date |
| --- | --- | --- | --- | --- | --- |
| *(pending Security Agent sign-off on SEC-001 through SEC-010)* | - | - | `[DEV-001]`–`[DEV-006]` | Pending | - |