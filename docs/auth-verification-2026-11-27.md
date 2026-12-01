# Vantage authentication verification — November 27, 2026

## Result and scope

The running email/password authentication flows passed in headless Google Chrome against the actual Vite frontend at http://localhost:5173, Express backend at http://localhost:3000, and configured PostgreSQL database. This is not a claim of complete Google OAuth or deployed production verification.

Existing uncommitted changes were preserved. No secrets were printed or changed. The SHA-256 checksum of `.env` matched before and after the audit. The two disposable accounts created for verification were deleted afterward; their favorite records were deleted during the tests, with account cleanup verified against PostgreSQL.

## Reproduced defects and fixes

1. **Incorrect long password accepted:** bcrypt truncates inputs after 72 bytes. A registered 72-byte password followed by an incorrect suffix still logged in. Login now rejects inputs over 72 UTF-8 bytes with the same generic 401 used for incorrect credentials. An automated regression test failed with 200 before the fix, then passed; the fixed behavior was also verified against real PostgreSQL with a Unicode password exactly 72 bytes long.
2. **Unsafe/inconsistent backend error responses:** malformed JSON and unexpected database failures fell through Express's default HTML error handler. In development this can expose internal details. The application now returns safe JSON with no-store caching: 400 for malformed JSON, 413 for oversized bodies, 415 for unsupported charset/content encoding, and a generic 500 for unexpected failures. Both original error regression tests failed before the fix. Code review identified the need to preserve 415 responses; two additional failing tests reproduced that regression before it was corrected.

Production changes are confined to `backend/src/routes/auth.ts` and `backend/src/app.ts`. Regression coverage was added to `backend/src/routes/auth.login.test.ts`, `backend/src/routes/auth.google.test.ts`, and `backend/tests/auth.integration.test.ts`.

## Real browser and running-service checks

The browser scripts completed 29 named checks. The two server/network failure UI checks used intercepted browser responses to exercise recovery; those are simulations, not actual database outages.

| Area | Verified behavior | Result |
| --- | --- | --- |
| Registration | Submit real UI form; account inserted; automatic follow-up login succeeds | Passed |
| Existing-account login | Correct password logs in through the real form and Vite API proxy | Passed |
| Input validation | Empty form, malformed email, short password, blank username, and UTF-8 password exceeding 72 bytes are rejected | Passed |
| Invalid credentials | Incorrect password displays generic UI error; nonexistent account returns generic API 401 | Passed |
| Duplicates | Re-registering an existing email with changed capitalization returns conflict and offers login | Passed |
| Refresh | Reload restores the authenticated account from its server cookie | Passed |
| Cookies | Session has future expiry, HttpOnly, SameSite=Lax, and root path; document.cookie cannot read it | Passed |
| Logout | UI logout removes session cookie; reload remains logged out; protected API returns 401 | Passed |
| Protected endpoints | Guests rejected; signed-in user can list/create/delete favorites | Passed |
| Account isolation | A second registered account cannot list or delete the first account's favorite | Passed |
| CSRF | Missing proof blocks registration and protected writes; foreign Origin fails even with a valid proof; valid proof allows writes | Passed |
| Forged session | Forged cookie cannot access favorites and becomes guest after browser reload | Passed |
| CORS | Actual backend preflight permits configured frontend Origin, credentials, and auth request headers | Passed |
| Error integration | Running app returns safe JSON for malformed input; simulated backend 500/network errors show useful form messages and allow retry | Passed |
| Client storage | Failed logins do not write legacy localStorage authentication data | Passed |
| Google initiation | Actual configured route redirects to accounts.google.com with state and S256 PKCE; Chrome reaches Google's sign-in page identifying Vantage | Passed up to sign-in |
| Google forgery | Running callback rejects forged state before authentication | Passed |

## Automated checks

`npm test`: **203 passed, 0 failed, 0 skipped** — 13 frontend and 190 backend checks, including nested cases.

`npm run typecheck`: passed for all configured workspaces.

`npm run build`: backend TypeScript build and frontend production build passed. Vite reports a JavaScript chunk larger than 500 kB; this does not fail the build.

`git diff --check`: passed.

Automated auth coverage also verifies bcrypt hashing and sanitized user responses; registration cannot assign admin privileges; missing/expired/invalid-signature/wrong-algorithm JWT rejection; role enforcement; session-bound and tampered CSRF proofs; invalid cookie precedence over Bearer tokens; session bootstrap and legacy exchange; cookie expiry preservation; failed logout retaining UI identity for retry; late bootstrap responses not overriding newer identity; expired sessions; and frontend handling of stale cached identity and protected API 401s.

OAuth provider/callback tests use controlled identities. They cover signed state/verifier cookies, state/PKCE forwarding, missing/mismatched/unsigned state, missing code, consent denial, callback replay after cookie consumption, invalid identity, verified-email requirements, existing Google user resolution, new user creation, email-account conflict without automatic linking, safe redirect destination, cookie session restoration, and Secure cookie issuance in production mode. These do not prove a real Google authorization-code exchange.

## Manual verification and limits

1. **Real Google login completion:** use an authorized Google account in the local UI; complete account selection/consent; verify callback succeeds, the account appears in Vantage, refresh preserves it, favorites work, and logout ends the browser session. Repeat for a returning Google user and an email already registered with a password. The Google sign-in screen was reached, but no Google account credentials or consent were supplied during this audit.
2. **Deployed HTTPS cookies:** production-mode tests assert Secure/HttpOnly/SameSite/path attributes, but real HTTPS browser behavior on the deployed frontend/backend origins was not exercised. Repeat registration, login, refresh, OAuth, and logout in that environment.
3. **Session revocation scope:** by code inspection, logout clears the browser cookies; JWTs are stateless and no server-side revocation list exists. Logout is not a guarantee that a separately copied token becomes unusable before its expiry. Token replay after logout was not tested or redesigned here.
4. Browser testing used desktop Chrome, not a cross-browser/mobile compatibility matrix. Backend outage handling was tested with a controlled query failure and frontend outages with browser interception, without taking down the configured database.

No automated failures remain. Full real Google OAuth success and production deployment behavior remain unverified, so the system should not be described as 100% verified.
