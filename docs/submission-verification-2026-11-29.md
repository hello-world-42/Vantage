# Vantage submission verification — November 29, 2026

## Readiness

**Not Ready for Submission against the full current SPEC.** Core implemented workflows were verified and corrected, but required satellite passes, rocket launches, aurora, wildfire/volcano feeds, light pollution and population remain unimplemented. A successful automated suite does not satisfy these missing requirements. Full real Google OAuth completion and deployed HTTPS behavior also need manual verification.

This report audits the code and running application against `SPEC.md`, especially §§2–3, module handoffs in §6, known issues in §7 and remaining work in §8. Historical completion claims were not accepted as fresh evidence. Existing uncommitted contributions were preserved. No environment file or credentials were changed or published. Live tests use disposable synthetic accounts, with cleanup verified separately.

## Evidence and exact results

Test environment: macOS, Node **24.5.0**, npm **11.5.1**, headless Google Chrome with software WebGL, desktop and 390×844 mobile emulation. The declared Node minimum (20.19.0), other operating systems/browser engines and physical devices were not separately exercised.

Final automated result: **273 tests passed, 0 failed, 0 skipped, 0 cancelled** — frontend 36 and backend 237. This is 70 more tests than the initial baseline (23 frontend and 47 backend). The counts include the runner's nested test cases; they are not a count of browser workflows.

| Command/check | Exact final result | Evidence |
| --- | --- | --- |
| `npm test` | 273 passed / 0 failed / 0 skipped / 0 cancelled; frontend 36, backend 237 | [Full named test output](verification-2026-11-29/automated-tests.txt) |
| Initial `npm test` before corrections | 203 tests: 202 passed /1 failed / 0 skipped; frontend 13/13, backend 189/190 | [Initial failure output](verification-2026-11-29/initial-tests.txt) |
| `npm run typecheck` | Exit 0; frontend and backend passed | [TypeScript output](verification-2026-11-29/typecheck.txt) |
| `tsc -p shared/tsconfig.json` | Exit 0; no diagnostics | [Shared output](verification-2026-11-29/shared-typecheck.txt) |
| Additional strict TypeScript check of `backend/tests/*.test.ts` | Exit 0; no diagnostics; ES2022/ESNext/Bundler/strict/resolveJsonModule/node types | [Backend test output](verification-2026-11-29/backend-test-typecheck.txt) |
| `npm run build` | Exit 0; backend tsc and frontend Vite production build passed | [Build output](verification-2026-11-29/production-build.txt) |
| Compiled backend/frontend HTTP smoke checks | 6 passed / 0 failed | [Named artifact results](verification-2026-11-29/compiled-artifacts.json) |
| `npm ls --all` | Exit 0; no invalid/extraneous/missing required dependency | [Dependency tree](verification-2026-11-29/dependency-tree.txt) |
| `npm audit --json` | 0 critical/high/moderate/low/info advisories | [Audit JSON](verification-2026-11-29/dependency-audit.json) |
| Known private credential scan of production browser JavaScript | 8 configured private values checked in memory; 0 matches; `.env` untracked and unchanged during scan | [Boolean/count-only result](verification-2026-11-29/credential-scan.json) |
| `git diff --check` | Exit 0; no whitespace errors | Run after integrated source changes |

The initial suite had 203 tests: 202 passed, 1 failed, 0 skipped (frontend 13/13; backend 189/190). Its country-resolver failure was corrected by preserving the teammate's grid-center callback contract. New query-validation, quota/privacy, search/auth/session-race and timed-out-settings regressions were observed failing before their respective fixes, then passed. Test fixture results are not presented as live provider observations.

Warnings investigated: the final main browser chunk is 2,407.82 kB (681.10 kB gzip). Mapbox dominates the existing static import; §7 explicitly accepts this warning, so the threshold was not raised to hide it. `npm ls` lists optional pg-mem adapter/pg-native and non-host-platform binary packages as absent; these are optional, the required graph validates, and the actual build executes. An initial Vite preview launched in development mode emitted a React configuration warning; launching the same final artifact with `NODE_ENV=production` removed it without changing `.env` or source.

## Browser verification

Final consolidated browser results: **57 passed, 0 failed, 4 skipped** — 43 real checks (including verified database cleanup) and 14 explicitly simulated failure/loading cases. The final fresh favorites/profile rerun passed **16/16**, with zero uncaught JavaScript exceptions. Retries are not counted as new checks.

[Exact named browser checklist](verification-2026-11-29/browser-checklist.md) · [Machine-readable evidence and history](verification-2026-11-29/browser-results.json) · [Desktop globe](verification-2026-11-29/globe-desktop.png) · [Final mobile search](verification-2026-11-29/mobile-search.png).

Real workflows exercised the actual configured PostgreSQL database through Chrome → Vite → Express: registration and automatic login, validation/duplicates/wrong passwords, cookie attributes and refresh persistence, protected favorites CRUD/isolation, search-result save/remove synchronization, profile username/email/password changes with current-password rejection, new-credentials login, logout, CSRF/Origin, CORS, forged cookies/state, globe selection/search/pins/Random/navigation/zoom/pan and a 390×844 mobile viewport. Google redirected to its actual Vantage sign-in screen with state/S256 PKCE; no personal credentials were entered.

The 14 simulated checks intercepted browser requests for provider/server/network failures, no results, delayed/stale search, location/card loading/retry/status/null/zero values, Random failure, auth errors and favorites/save failures. These demonstrate recovery UI, not real upstream outages.

Four explicit browser skips:

1. Complete real Google credentials/consent/code exchange and callback.
2. A deployed HTTPS production browser runtime (local compiled-artifact HTTP checks were separate and passed).
3. Mutating live shared administrator/provider settings; guest 401/user 403 were checked live, while privileged mutation behavior was checked with controlled repositories and pg-mem.
4. Physical devices and Safari/Firefox engines; Chrome mobile emulation is not physical-device coverage.

Earlier attempts are retained, not relabeled as passing: the first browser run had 26 passes/5 failures (three incorrect test selectors and two not-yet-mounted route expectations). An interim rerun recorded a `null.userId` exception during development Fast Refresh and dependent workflow failures. The likely cause is preserved old hook state across source edits, but that is an inference; the error did not reproduce in the final fresh run. Additional ambiguous Mapbox result selectors were corrected before the stable rerun. Final exact outcomes use the latest valid result for each named check; obsolete attempts remain described in the JSON evidence.

Disposable accounts were deleted by exact generated addresses, including the address used by profile email-change tests. The recorded initial and final cleanup queries found **zero remaining test users and zero remaining favorites for the deleted final-run user IDs**. Existing users/provider switches were not modified. Temporary artifact servers were stopped; the original frontend/backend development servers remain running.

## Requirement-by-requirement checklist

Status meanings: **Verified** has current executable or browser evidence; **Partial** has a known limitation or only simulated coverage for part of the requirement; **Missing** has no implementation; **Manual** cannot be fully established by available automated/local checks; **Optional** is explicitly optional/deferred by the SPEC. Evidence references are expanded with final results below.

| SPEC requirement / acceptance criterion | Implementation and evidence | Status |
| --- | --- | --- |
| §1 preserve ownership, architecture and secrets | Existing work preserved; no pushes, merges or credential changes. Local audit claim recorded. | Verified |
| §2.1 interactive 3D globe | Mapbox globe, real tiles, pan, zoom, selection marker; real Chrome exercise. | Verified — live Chrome |
| §2.3 guests can explore/search/view data/use Random | Public routes, guest dashboard, controls; live provider and browser checks. | Verified — live Chrome |
| §2.3 registration and email/password login | bcrypt/JWT server, cookie frontend, validation and safe errors. Existing security suite plus real disposable accounts. | Verified — live Chrome |
| §2.3 Login with Google | PKCE, signed state/verifier, verified Google identities, cookie callback. Automated provider tests and real sign-in entry. | Partial — real consent/code exchange manual |
| §2.3 registered users save/view/delete favorites | Existing protected API plus added search stars and list refresh. | Verified — live Chrome |
| §2.3 profile username/email/password, no picture | Added protected profile API and compact account dialog; current password required for credential changes. | Verified — automated and live Chrome |
| §2.3 logout | Server clears session/CSRF cookies; frontend retains identity on failure for retry. | Verified — live Chrome |
| §2.3 inherited roles | User/admin middleware; admin can access user features; stale privileged JWT is rechecked against database. | Verified — automated tests |
| §2.3 admin user management, no UI | Added list/role-update/delete API with transactional protection against self/last-admin removal. | Verified — router/SQL tests; live concurrency manual |
| §2.3 admin source enable/disable | Added source-management API and settings resolver before cached provider reads. | Verified — automated tests; live shared setting changes skipped |
| §2.4 fast loads via caching | Per-module TTL, 0.25° grid, bounded memory cache and singleflight. | Verified — unit/integration tests |
| §2.4 rate limiting / quota protection | Added bounded per-IP login/register and public-data quotas with Retry-After. | Partial — one-process limits; no distributed/provider-wide quotas |
| §2.4 server-side private API keys | Provider requests stay backend-side; only approved public Mapbox map token goes to browser. | Verified by source/build architecture review |
| §2.4 frontend only calls backend for data | Relative /api helpers and Vite proxy. Mapbox map tiles/styles are the approved direct browser SDK exception. | Verified |
| §2.4 source attribution | Open-Meteo/CAMS/CC BY credits, USGS/NWS links and calculated astronomy label. | Verified by renderer tests/source |
| §2.5 required stack/workspaces/Node floor | React/Vite/Tailwind/Mapbox, Express/TypeScript, shared workspace, pg/bcrypt/JWT/Google auth. Dependency/type/build checks. | Verified |
| §2.6 landing description and globe link | Landing page and client-side navigation. | Verified — live Chrome |
| §2.6 centered collapsed globe / shift when dashboard opens | Existing padding and panel transitions retained; zoom/drag/browser checks. | Verified — live Chrome |
| §2.6 search below wordmark on globe screen | Existing layout preserved; desktop/mobile browser check. | Verified — live Chrome |
| §2.6 Random and Saved Locations inside dashboard | Default dashboard state and Back control retained. | Verified — live Chrome |
| §2.6 search results have favorite stars | Added accessible result save controls, guest auth prompt, busy/duplicate protection. | Verified — automated and live Chrome |
| §2.6 auth modal with Google button above password form | Existing modal retained. | Verified — live Chrome |
| §3.1 browser → Vite proxy → Express → services/DB | Real location/search and account requests use same-origin proxy. | Verified — live/API/browser evidence |
| §3.2 all ModuleResult states | ok/not_applicable/error/disabled envelope plus loading cards; explicit failures and absent values. | Verified — committed renderer tests |
| §3.2 parallel isolated providers | Promise.allSettled; failure of NWS cannot hide worldwide USGS/weather/astronomy. Metadata currently precedes provider work. | Verified — provider integration tests |
| §3.2 module registry/scope/TTL | Six implemented modules registered; daily astronomy cache key crosses UTC date correctly. | Verified |
| §3.2 grid-center API queries | Environmental services use cell centers; names use exact clicked coordinates separately. UI discloses cell approximation. Legacy country callback retains cell contract. | Verified |
| §3.2 lazy cache/no background jobs | Cache filled on demand; no job scheduler added. | Verified |
| §3.2 singleflight | Concurrent module/country-metadata reads shared; temporary Mapbox geocodes are not persisted. | Verified |
| §3.2 bounded requests/timeouts | Provider/body abort deadlines, module timeout, frontend debounce/cancellation/18-second deadline. | Verified — mocked stalls/abort regressions |
| §3.2 global-list cache/filter design | Architecture supports global modules, but launch/volcano list clients are empty. | Partial |
| §3.2 provider settings respected even when data cached | Settings checked before cached data; configured DB errors fail closed without leaking details. | Verified — automated tests |
| §3.2 app/server separation | createApp injection tested; compiled server successfully started on separate port. | Verified |
| §3.3 single ignored .env / Vite public env boundary | Existing configuration reused unchanged. | Verified by source/repository review |
| §3.3 ports and proxy | Existing frontend 5173 / backend 3000 plus isolated artifact checks on 5174/3101. | Verified |
| §3.4 Mapbox forward search | Live Atlanta/Tokyo and browser New York; query validation and normalized lat/lng. | Verified |
| §3.4 Mapbox reverse city/country | Atlanta/Tokyo/Los Angeles resolve; ocean/poles remain unknown without guessed names. | Verified |
| §3.4 weather and daily UV | Real Open-Meteo model data; null/zero/range/unit validation; UTC daily max clearly labeled. | Verified |
| §3.4 air quality | Real Open-Meteo/CAMS AQI and pollutants; modeled data labeled; malformed/all-null tests. | Verified |
| §3.4 USGS earthquakes | Live Southern California catalog returned 39 events; bounds, magnitude, timestamps and USGS links checked. | Verified |
| §3.4 NWS US alerts | Live US empty-alert result; international/unknown/configuration and outage cases covered; actual nonempty alert display simulated. | Partial — active-alert response depends on real events |
| §3.4 Open-Meteo marine | Real Pacific/antimeridian wave data; inland/polar no-data result; nearest-cell policy. | Verified |
| §3.4 sun/moon astronomy | SunCalc computes UTC solar/moon events, illumination and phase; equinox/polar/date-line tests. | Verified — calculations, not observations |
| §3.4 N2YO satellite passes | Client/service remain empty. | Missing |
| §3.4 Launch Library rocket launches | Client/service remain empty. | Missing |
| §3.4 NOAA SWPC aurora | Client/service remain empty. | Missing |
| §3.4 NASA FIRMS wildfire data | Client remains empty; no fake fires rendered. SPEC source choice still requires validation when implemented. | Missing |
| §3.4 GVP volcano data | Client remains empty; no fake volcano activity rendered. | Missing |
| §3.4 VIIRS light pollution and SEDAC population | No preprocessed datasets or working static service. Account/download/preprocessing needed. | Missing |
| §3.4 optional OpenAQ fallback | Empty optional fallback; primary air-quality provider works. | Optional |
| §3.4 AstronomyAPI alternative | Empty keyed alternative; SPEC-preferred SunCalc implemented. | Optional — alternative fulfilled by SunCalc |
| §3.5 actual PostgreSQL integration | Fresh real browser registration/session/favorite operations and exact-account cleanup; migration tests use pg-mem. | Verified — live PostgreSQL and exact cleanup |
| §3.5 tables/keys/uniqueness/hash/Google-only users | Migrations 001–003, repository parameterization and pg-mem/auth tests; no migration writes to live DB. | Verified |
| §3.5 canonical seeded providers/idempotency | Six-row seed and rerun tests; switches mapped to provider names. | Verified |
| §3.5 live API data not stored in DB / guests not persisted | Data modules use cache only; no guest insert path. | Verified by source review |
| §3.6 health/geocode/location/random endpoints | Automated input/response tests and real proxy/artifact checks. | Verified |
| §3.6 register/login/CSRF/session/logout endpoints | Existing backend/frontend security and regression suites plus real browser flow. | Verified — live Chrome |
| §3.6 OAuth initiation/callback | Automated mocked success/error/security cases, real provider entry and forged-state denial. | Partial — real successful Google callback manual |
| §3.6 profile endpoint | Added GET/PUT with sanitized output, current-password checks, duplicate/conflicting change handling. | Verified — automated and live Chrome |
| §3.6 favorites endpoints | Existing CRUD retained; cache/privacy headers and new UI tested. | Verified — live Chrome |
| §3.6 admin endpoints | Added role-protected APIs, source switches, validation and mutation safety. | Verified — router/pg-mem tests; guest/user denials live |
| §3.7 HttpOnly/host-only/Lax/root-path/session expiry | Existing unit and real-browser assertions; no localStorage JWT trust. | Verified — live Chrome |
| §3.7 production Secure/HTTPS and same origin | Production-mode cookie tests; local SPA artifact fallback passes. No deployed HTTPS origin tested. | Partial / Manual |
| §3.7 signed session-bound CSRF and exact Origin | Tamper/foreign-origin/missing-proof tests, cookie precedence and no arbitrary mutation replay. | Verified — automated and live Chrome |
| §3.7 session restore/error handling and logout failure | Existing AuthContext race/outage tests plus new UI behavior checks. | Verified — automated and live Chrome |
| §3.7 compatibility migration/retirement | Cookie frontend works; backend legacy JSON-token/Bearer/exchange support remains. The current frontend discards `vantage.auth` instead of performing the planned legacy-token exchange, so old cached-only logins require signing in again. | Partial — migration differs from rollout contract; coordinated retirement outstanding |
| §7 large Mapbox bundle | Build warning investigated: main bundle 2,407.82 kB uncompressed / 681.10 kB gzip; SPEC explicitly accepts warning. | Known limitation |
| §7 atomic all-modules response | Dashboard waits for slowest provider; failures are isolated and frontend deadline prevents endless loading. | Known design limitation |
| §7 forgot-password flow | No reset/email infrastructure; SPEC explicitly leaves team decision open. | Optional / deferred decision |
| §8 optional Redis/per-provider throttle | Redis/throttle stubs remain; memory cache and added request limits work. CACHE_DRIVER=redis still not honored. | Optional / limitation |
| §8 deployment/production OAuth/SPA fallback | Local built SPA known routes pass; no deployment chosen or production redirect registration verified. | Manual / incomplete deployment |
| §8 testing scenarios | This report plus committed tests provide scenarios and evidence. | Verified — this report and named tests |
| §2.1/§8 ERD, use-case diagram, wireframes, sprint reports | Figma reference and DB schema present; final submitted class artifacts not verified by coding audit. | Manual — non-code deliverables |

## Confirmed defects and changes

1. Restored the legacy country resolver's grid-center input contract after its existing regression failed. Exact-click city/country metadata remains separate.
2. Rejected blank/array/nested coordinates before aggregation; the new regression failed first, then passed after scalar validation was added.
3. Added missing request quotas and no-store headers for private favorites responses; application security tests demonstrated the gaps before wiring fixes.
4. Added missing profile/admin/source-switch functionality and frontend save controls with focused tests.
5. Search now rejects stale/aborted responses, retains rows on whitespace-only query edits, and matches six-decimal PostgreSQL favorite coordinates so a reload does not re-enable duplicate saves. Saves/removals synchronize all mounted views without a location-selection side effect.
6. Late login/registration callbacks cannot update UI after closing/switching the modal; old favorite-deletion results cannot invalidate a renewed login, including A→logout→A transitions or clear its newer pending operation.
7. Provider switch results that arrive after timeout cannot enter the cache. Cache age starts when the read starts, bounding switch staleness rather than extending it by database latency. Independent review identified these edge cases; each received a failing/passing regression.

### Files changed in this audit

This inventory concerns this audit; previously dirty authentication/sidebar/README/dependency work remains preserved and is not reattributed as a new fix.

- Backend integration: `backend/src/app.ts`, `backend/src/aggregator/aggregateLocation.ts`, `shared/src/schemas.ts`.
- Backend core additions: `backend/src/routes/profile.ts`, `backend/src/routes/admin.ts`, `backend/src/middleware/rateLimit.ts`, `backend/src/db/providerSettings.ts`.
- Backend tests: new `backend/tests/dataModules.integration.test.ts`, `backend/tests/app.security.test.ts`, `backend/src/routes/profile.test.ts`, `backend/src/routes/admin.test.ts`, `backend/src/routes/accountRepositories.test.ts`, `backend/src/middleware/rateLimit.test.ts`, `backend/src/db/providerSettings.test.ts`; expanded `backend/tests/location.route.test.ts`.
- Frontend behavior: `frontend/package.json` (test discovery), `frontend/src/api/client.ts`, `frontend/src/components/Search/Search.tsx`, `frontend/src/components/TopBar.tsx`, `frontend/src/components/auth/AuthModal.tsx`, `frontend/src/components/favorites/useFavorites.ts`; new `frontend/src/components/profile/ProfileDialog.tsx`.
- Frontend coverage/support: new `frontend/src/testUtils.ts`, `frontend/src/hooks/useLocationData.test.tsx`, and `frontend/src/components/{LocationPanel/LocationDetails,Search/Search,profile/ProfileDialog,favorites/useFavorites,auth/AuthModal}.test.tsx`.
- Documentation: `SPEC.md`, this report and `docs/verification-2026-11-29/` evidence artifacts. No `.env`/credential changes, dependency upgrades, commit, push or deployment in this audit.

Admin/source/profile SQL tests use pg-mem in addition to mocked repository tests. pg-mem cannot execute PostgreSQL table locks: only `LOCK TABLE` is intercepted in the SQL test; the actual user/source SQL executes. Real simultaneous administrator mutations and production authorization should be verified on PostgreSQL before relying on that concurrency guarantee.

## Live data accuracy and limits

Real `/api/location` calls through the running Vite proxy returned HTTP200 for Atlanta, Tokyo, Pacific Ocean, North Pole and antimeridian selections. All five returned successful weather, air quality, USGS and calculated astronomy modules. NWS coverage was correctly limited; marine data was present offshore and unavailable inland/at the tested pole. Reverse names/country were available for cities and explicitly unavailable for ocean/pole points. Returned timestamps, coordinates and sources were retained as evidence rather than hardcoded expected live readings.

An isolated compiled backend also returned real Los Angeles data and 39 USGS events within the 500 km / M2.5+/seven-day query. Every returned event's radius, time window, magnitude and official URL were asserted. This checks provenance and internal consistency; it does not independently calibrate the weather/air-quality models or SunCalc against measurement stations/almanacs.

No real wildfire/volcano/satellite/aurora/light-pollution/population feed was tested because those clients/data are unimplemented. Synthetic fixtures in tests are explicitly fixtures; intercepted browser failures are simulations, not actual outages.

## Remaining submission blockers and manual checks

- Implement the required missing space/hazard/static-data features or obtain an explicit approved scope reduction; do not mark them complete by omitting cards.
- Complete Google account selection/consent with an authorized human and verify real callback/new and returning users, email conflict, refresh, saved locations and logout.
- Verify production HTTPS, reverse proxy, SPA fallback and Google redirect URI in the chosen deployment; do not infer deployed readiness from local Vite preview.
- Verify non-code class deliverables and any external rubric not contained in SPEC.
- OAuth-only credential changes require an additional identity-verification flow; username editing remains available. Stateless copied JWTs remain valid until expiry; no server-side revocation/password-change invalidation system was added. Admin routes additionally recheck current database roles. The planned legacy-localStorage token exchange is not used by the current frontend, which discards the obsolete cache and requires login when no cookie exists; this pre-existing rollout difference remains explicit rather than being silently changed during this audit.
- Per-IP rate limits are in-process and require deployment-specific proxy/distributed quota design for multiple servers; existing static datasets and optional Redis remain absent.
