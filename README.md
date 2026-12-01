# Vantage

Run `npm install`, then `npm run dev` to start the frontend at
`http://localhost:5173` and the backend at `http://localhost:3000`.

## Local authentication

Use the same hostname for the browser, `CLIENT_URL`, and
`GOOGLE_CALLBACK_URL`. For the default setup, use `localhost` throughout;
opening the frontend at `127.0.0.1` creates a different cookie host and browser
origin. Register the exact backend callback URL
`http://localhost:3000/api/auth/google/callback` with Google. Keep local HTTP
runs in development mode; production requires HTTPS and Secure cookies.

After Google redirects to `CLIENT_URL`, AuthProvider restores the user from
`GET /api/auth/session`. The JWT stays in an HTTP-only, host-only cookie with
`SameSite=Lax` and `Path=/`. API calls include credentials; state-changing
requests obtain a session-bound CSRF proof from `/api/auth/csrf`. Logout calls
the backend so the session and CSRF cookies are cleared with matching options.
Frontend route availability does not replace backend authentication or role checks.

Run `npm test`, `npm run typecheck`, and `npm run build` to verify changes.
Tests use synthetic identities and do not require real Google credentials.
