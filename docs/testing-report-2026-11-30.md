# Vantage testing report

**Report date:** November 30, 2026

**Scope:** Local frontend, API, PostgreSQL, live data providers, and the compiled app over local HTTPS. No deployment was performed.

## Results at a glance

| Check | Latest recorded result |
| --- | --- |
| Standard automated suite | **295 passed, 0 failed, 0 skipped** on both Node 20.19.0 and Node 26.0.0. Each run counted 39 frontend and 256 backend checks. |
| TypeScript and production build | Passed. The frontend build emitted the existing large Mapbox bundle warning. |
| November 29 browser audit | **57 passed, 0 failed, 4 deferred manual checks**. This included 43 checks against running services and 14 simulated checks. Later browser retests are recorded below. |
| PostgreSQL concurrency | One separate integration test passed on both Node versions using disposable PostgreSQL 18.6. |
| Compiled app over local HTTPS | Chrome passed the routing, live pin, API, and cookie checks described below. |

The browser audit and follow-up checks used desktop Chrome and mobile viewport emulation. The automated totals are separate runs of an evolving suite and should be read independently. The dated submission report captures the earlier state of the app. Later feature retests are documented in this report and in the project spec. [Project spec and verification history](../SPEC.md) · [November 29 submission verification](submission-verification-2026-11-29.md)

## Browser and API checks

| Area | What we verified |
| --- | --- |
| Landing page and globe | Guest landing page and attribution rendered. The main button opened the live 3D globe. Dragging, zooming, browser navigation, and opening or closing the dashboard worked. |
| Search and pinning | Live place search supported keyboard selection and opened the location dashboard. Clicking the globe dropped an ocean pin. Random opened a valid location. Simulated empty results, outages, and slow superseded requests exercised the error and recovery paths. |
| Registration and login | Form validation and password visibility worked. Registration created a PostgreSQL account and signed it in. Duplicate email checks were case-insensitive. An incorrect password produced a generic error, a correct password signed in, refresh restored the session, and logout returned the browser to guest state. |
| Saved locations | The search star saved a place and updated the sidebar immediately. Saved places survived reload, reopened the correct pin, and could be removed. A second account could neither list nor delete the first account’s favorites. Disposable test accounts and favorites were cleaned up. |
| Profile | A username edit persisted in the session and database. Password-backed accounts needed the current password to change email or password, and the updated credentials worked at the next login. The Google-only path has a separate verification result below. |
| Session and access controls | Browser and API checks covered cookie attributes, forged-session rejection, CSRF and Origin enforcement, guest `401` responses, normal-user `403` responses for admin routes, and safe JSON errors. A disposable browser account exchanged its legacy token for a cookie, retained its saved location through refresh, and logged out. |
| Loading, retry, and narrow layouts | Simulated faults exercised loading, retry, and partial-data states. Chrome mobile-width checks covered the landing page, globe, search, profile layout, and logout. Final desktop audit runs recorded no uncaught application exceptions. |
| Compiled app | Local HTTPS served `/`, `/globe`, and `/auth/callback` directly. A live Mapbox pin returned weather. The API health endpoint worked, an unknown API path returned JSON `404`, and Chrome verified Secure session cookies and construction of the Google authorization redirect. |
| Administrator concurrency | A database lock queued concurrent administrator demotion and deletion. Exactly one mutation succeeded, one administrator remained, and the account that lost its administrator role could no longer change provider settings. |

[Browser checklist](verification-2026-11-29/browser-checklist.md) · [Browser results](verification-2026-11-29/browser-results.json) · [Compiled-artifact HTTP checks](verification-2026-11-29/compiled-artifacts.json) · [Earlier authentication audit](auth-verification-2026-11-27.md)

## Location data and regression retests

| Area | Result |
| --- | --- |
| Weather and UV | Backend logs confirmed an Open-Meteo timeout for the Ganga Ihala Korale, Sri Lanka, grid cell at `7.125, 80.625`. A controlled timeout test passed after adding a single bounded retry. The live API and Chrome displayed temperature and UV at the same cell afterward. |
| Air quality, earthquakes, NWS alerts, astronomy, and marine | Automated and local API checks covered the registered cards and their independent states. Live checks included USGS earthquakes, modeled air quality, Pacific wave data, and an empty US NWS alert response. The active-alert display was simulated. Coverage checks exercised NWS outside the US and marine readings inland. |
| Sky Conditions | The bundled VIIRS and SEDAC grids regenerated byte for byte. New York, Atlanta, and Tokyo returned readings, and Chrome displayed the card from an Atlanta pin. An open Pacific test preserved a valid zero radiance and unavailable population coverage. Migration 004 seeded the missing provider settings, which had caused readings to appear as turned off. The migration runner completed successfully on rerun. |
| Space | Live Atlanta and Tromsø requests exercised ISS predictions, nearby launches, and aurora probability. Chrome displayed all three sections in Atlanta. Tromsø exercised a real zero-pass response. Controlled rate-limit and provider-switch checks confirmed that the feeds operate independently. |
| Satellite fire detections | Atlanta displayed an empty result and Tamale, Ghana, displayed live NASA FIRMS detections. The user’s spot check showed five displayed detections out of 68. Detection totals depend on the location and query time. |
| Volcano reports | Atlanta displayed an empty result. Hilo, Hawaii, displayed the Kīlauea weekly report and its age warning. Controlled tests confirmed that a failed volcano feed leaves fire data available. |
| Google-only profile changes | The real local Google verification flow returned to Profile without the required `auth_time` claim, so the app kept email and password editing locked. A controlled provider test with a fresh claim verified email and password changes and subsequent password login. Automated checks also covered stale or missing claims, a mismatched Google identity, and a changed Vantage session. |
| Minimum supported Node version | Initial Node 20 verification exposed a shared TypeScript loading issue in the built server and a missing browser global in the frontend test setup. Both were corrected. The full suite and local HTTPS retest then passed on the minimum supported runtime. |

[Feature retests in the spec](../SPEC.md#6-completed) · [Earlier live location results](verification-2026-11-29/live-locations.json) · [USGS Los Angeles evidence](verification-2026-11-29/los-angeles-usgs.json)

## Automated test history

| Checkpoint | Recorded result |
| --- | --- |
| November 27 authentication verification | 203 passed, including 13 frontend and 190 backend checks. |
| November 29 submission checkpoint | 273 passed, including 36 frontend and 237 backend checks. |
| Sky Conditions | 281 passed. |
| Space | 282 passed. |
| Satellite fire detections and volcano reports | 286 passed. |
| Legacy session migration and Google-only profile verification | 292 passed. |
| Weather & UV retry | 294 passed. |
| Final local regression suite | 295 passed on each Node version, plus the separate PostgreSQL concurrency test. |

[November 27 auth results](auth-verification-2026-11-27.md) · [November 29 automated log](verification-2026-11-29/automated-tests.txt) · [Typecheck log](verification-2026-11-29/typecheck.txt) · [Build log](verification-2026-11-29/production-build.txt) · [Later results in the spec](../SPEC.md#6-completed)

## Remaining verification

- **Google-only credentials.** Enable **Session age claims** for the Google Auth Platform project, then repeat the real Profile flow with a Google-only test account. Verify that email and password editing unlock and that the saved credentials work at login. [Google setup requirements](https://developers.google.com/identity/siwg/security-bundle#setup)
- **Legacy login retirement.** The retirement candidate was tested in an isolated copy. It passed 37 frontend checks, 21 targeted backend checks, and typechecking. The shared checkout still has the compatibility routes. The team must confirm the cookie-session rollout before retiring those routes and running the full suite against the retirement change. [Session rollout contract](../SPEC.md#37-browser-auth-decision-and-handoff-task-10-agreed-2026-11-15)
- **Public HTTPS.** The browser checks ran locally. The public hostname, public Google callback, and session and API behavior at that origin remain unverified. Deployment is on hold.
- **Browser and environment coverage.** The formal browser suite used Chrome with mobile emulation. Physical phones, a full Safari and Firefox pass, and provider-setting changes on a shared instance remain unverified. The concurrency check used a disposable local database.

## Rerun locally

Run these commands from the repository root with Node 20.19.0 or newer and the project dependencies installed.

```sh
npm test
npm run typecheck
npm run build
```

For the separate PostgreSQL check, set `VANTAGE_TEST_DATABASE_URL` to a disposable loopback PostgreSQL database. The test creates and removes a uniquely named schema.

```sh
node --import tsx --test backend/tests/postgres/admin.test.ts
```
