# Browser audit final results

Generated: 2026-11-29T18:33:00.028Z
Totals: 57 pass, 0 fail, 4 skip.
Real: 43 pass; simulated: 14 pass; manual: 4 skip.

Each item below is the latest valid outcome for its exact named check. Retries are retained in separate history artifacts.

- PASS [real] landing page guest content and attribution
- PASS [real] landing CTA opens live rendered 3D globe
- PASS [real] desktop zoom buttons and globe drag respond
- PASS [real] desktop dashboard opens collapses and is inert when closed
- PASS [real] guest saved locations login prompt and modal Escape/focus
- PASS [real] live place search keyboard selection and module dashboard
- PASS [real] back to dashboard clears selected pin and search clear works
- PASS [real] live Random selects valid coordinates and opens modules
- PASS [real] live globe click drops ocean pin and opens independent modules
- PASS [real] logo navigation browser back and unknown route recovery
- PASS [real] guest favorites/profile/admin APIs reject access
- PASS [real] registration frontend validation and password visibility
- PASS [real] real UI registration automatic login and PostgreSQL user
- PASS [real] session cookies HttpOnly SameSite path expiry and no localStorage JWT
- PASS [real] browser refresh restores authenticated user
- PASS [real] CSRF protection rejects missing token and foreign Origin
- PASS [real] authenticated real favorite create read DB persistence and invalid values
- PASS [real] saved location sidebar loads real favorite selects it and pin
- PASS [real] second real account cannot list or delete first account favorite
- PASS [real] saved location UI remove deletes real owned database row
- PASS [real] normal user admin API forbidden
- PASS [real] real UI logout removes cookie refresh stays guest
- PASS [real] wrong-password UI error remains generic
- PASS [real] duplicate registration is case insensitive in real UI
- PASS [real] existing account real UI login works after logout
- PASS [real] malformed JSON rejected safely and forged OAuth state rejected
- PASS [real] configured CORS supports browser credentials
- PASS [real] real Google authorization redirect state PKCE and actual provider sign-in screen
- PASS [real] forged browser cookie restores guest and cannot access favorites
- PASS [real] mobile landing and globe fit 390px viewport with usable bottom sheet
- PASS [real] no uncaught application JavaScript exceptions in live desktop workflows
- PASS [real] guest search result star opens login without selecting a place
- PASS [real] fresh UI registration for changed favorites/profile verification
- PASS [real] search star saves real DB favorite and immediately refreshes sidebar
- PASS [real] favorite refresh persists and removal resets search star
- PASS [real] new search grid keyboard selection still opens real location
- PASS [real] profile dialog loads real user with no password hash exposure
- PASS [real] profile username UI update persists in session and PostgreSQL
- PASS [real] profile credential changes require current password and reject wrong password
- PASS [real] profile email and password UI changes persist and new credentials log in
- PASS [real] final mobile search stars and profile fit 390px viewport
- PASS [real] no uncaught application JavaScript exceptions after favorites/profile updates
- PASS [simulation] simulated search minimum length makes no request
- PASS [simulation] simulated no search matches shows empty state
- PASS [simulation] simulated geocoder HTTP outage shows recoverable error
- PASS [simulation] simulated geocoder network outage shows error
- PASS [simulation] simulated search clears stale results and keyboard Escape closes popup
- PASS [simulation] simulated slow superseded search cannot overwrite new result
- PASS [simulation] simulated module states preserve zero/null and partial success
- PASS [simulation] simulated location loading skeleton appears until response
- PASS [simulation] simulated location HTTP failure Retry recovers to data
- PASS [simulation] simulated location network failure offers Retry
- PASS [simulation] simulated Random failure retries successfully
- PASS [simulation] simulated login server and network errors permit retry without local credentials
- PASS [simulation] simulated registration success with follow-up login failure preserves created-account guidance
- PASS [simulation] simulated favorites list failure Retry recovers and star save failure is visible
- PASS [real] exact disposable account and favorite database cleanup verified
- SKIP [manual] complete Google sign-in and callback with real Google credentials: Real OAuth state/PKCE redirect and actual Google Email or phone entry screen verified. No personal Google credentials supplied or entered; callback success requires a legitimate test Google account.
- SKIP [manual] deployed production browser runtime: This browser suite targeted existing localhost:5173 Vite development runtime and localhost:3000 backend. No deployment performed. Primary agent independently owns compiled-artifact HTTP/build validation.
- SKIP [manual] administrator session changes live data-source enablement: Guest 401 and normal-user 403 verified live; no existing administrator credentials or data-source settings touched. Primary/backend agents own repository/integration admin tests.
- SKIP [manual] physical mobile devices Safari and Firefox: Browser coverage is desktop Google Chrome headless with software WebGL and 390x844 mobile emulation. No physical devices or additional browser engines exercised.

Observed historical development issue: interim run recorded null.userId during Fast Refresh; no uncaught exception or failed check in the final fresh stable 16-case rerun. The HMR explanation is an inference.
Both cleanup rounds verified no disposable users remain; final cleanup also verified no favorites remain for the deleted user IDs.
