# Authentication Verification Plan

**Goal:** Verify the running registration/login integration, fix reproduced defects, and document limits without changing secrets.

**Approach:** Preserve existing workspace changes. Use the configured local services and PostgreSQL with temporary audit identities; remove only those identities afterward. Keep OAuth provider tests separate from real Google consent. Add regression tests before each fix.

- [x] Run the existing tests and inspect routes, session/cookie security, frontend state, and error handling.
- [x] Exercise registration, duplicate and invalid inputs, login, refresh, logout, protected favorites, and CSRF in Chrome against the running services.
- [x] Check the real Google authorization redirect; test callback security with controlled provider fixtures and report real consent as manual if credentials are unavailable.
- [x] Reproduce and regression-test discovered defects, then apply focused fixes.
- [x] Run all tests, workspace type checks, and production builds; confirm the .env checksum is unchanged.
- [x] Save the evidence, limitations, and manual verification steps in an audit report.
