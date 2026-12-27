# Local API setup

## Swagger UI in the browser

Start the API with `npm run dev` in this folder (Node.js 24), then start the frontend with `npm run dev` in `../phychology.flow_front`. Open **http://localhost:5173/api/docs/**. The Vite `/api` proxy forwards both Swagger assets and API calls to port 3000. Use `localhost` consistently. `APP_ORIGIN` must be `http://localhost:5173` for this local setup.

Expand an operation, click **Try it out**, edit the JSON, then click **Execute**. For registration choose a synthetic `.test` email and your own temporary password of 15–128 characters. Register, then login with the same credentials, call `/me`, logout, and call `/me` again (401 expected). The browser stores and sends the HttpOnly session cookie automatically; do not paste tokens into **Authorize**. Requests affect the database configured for the running API and count toward its rate limits.

The raw contract is served at `/api/docs/openapi.json`. Opening the UI directly at http://localhost:3000/api/docs/ works for reading, but auth POSTs from that origin are rejected by the configured Origin protection. The UI uses local npm assets and disables the external Swagger validator. When running compiled code, keep `docs/openapi.json` alongside `dist/` in the API package.

The OpenAPI 3.1 contract for the current API is in [docs/openapi.json](docs/openapi.json). Open it with a Swagger/OpenAPI viewer to browse health, psychologist authentication and the five administrative endpoints. It documents the existing routes; changing the document does not change API behavior. Keep it in sync with [docs/auth-api.md](docs/auth-api.md) and the integration tests.

### Administrative API handoff (BACK-08)

Use **Admin Auth** with an account created by the local CLI. In Swagger UI at the Vite origin, run the following steps under `/api/v1/admin`.

1. POST `/auth/login` with email and password, then GET `/auth/me`. Both return 200 with the same admin.
2. GET `/accounts` under **Admin Accounts**. Copy the X-Request-Id response header.
3. GET `/audit-logs` under **Audit Logs** with that requestId. Retry briefly if the background insert is pending.
4. POST `/auth/logout` without a body. Handle 204 without decoding JSON. GET `/auth/me` now returns 401.

The OpenAPI security scheme is now named `adminCookie` (previously `PfAdminSession`). The cookie name remains `pf_admin_session`. See [BACK-08 results](../docs/admin-backend/BACK-08-report.md).

The API is a TypeScript/Express modular monolith in this folder. The existing Vite application remains in the sibling `phychology.flow_front` folder. This stage tests the API directly, before adding frontend integration.

## Provision local PostgreSQL

PostgreSQL 19 is expected on `localhost:5432`. On this computer, `phychology_flow_dev` and `phychology_flow_test` have already been created in pgAdmin with separate non-superuser owners. Local `.env` and `.env.test` are configured and excluded from Git. For a fresh setup on another computer, run the following from a terminal opened in this folder that can authenticate as a local PostgreSQL administrator:

```powershell
& 'D:\DB\bin\psql.exe' -h localhost -p 5432 -U postgres -d postgres -W -f scripts/setup-local-db.sql
```

The script refuses to proceed if either named role or database already exists. It creates two non-superuser login roles: `flow_app` owns and can connect only to `phychology_flow_dev`, and `flow_test_app` owns and can connect only to `phychology_flow_test`. `psql` prompts privately for each new role password. If the names already exist, inspect them in DBeaver/pgAdmin before deciding what to do; the script does not reset or remove them.

On a fresh setup, copy `.env.example` to `.env` and `.env.test.example` to `.env.test`. Enter the corresponding password locally in each file. Percent-encode special characters in URL credentials. Both files are ignored. Never put `DATABASE_URL` in a `VITE_*` variable.

## Migrate and run

Use Node.js 24 on this Windows computer: its installed Node.js 22.12.0 crashes while loading the `argon2` native module, while the available Node.js 24.22.3 loads it and passes the API tests. From this folder:

```powershell
npm install
npm run migrate
npm run migrate:test
npm run dev
```

The dev server checks PostgreSQL before listening on port 3000. Verify `http://localhost:3000/api/v1/health` returns `{"status":"ok"}`. `NODE_ENV=production` requires HTTPS for the session cookie.

## Manage local administrators (BACK-02)

Use an interactive PowerShell terminal in this directory with Node.js 24 and the
BACK-01 migrations applied. Check that the effective DATABASE_URL targets the intended
local database. An existing environment variable takes precedence over the value in .env.

```powershell
node -v
npm run admin:create
```

Enter a display name (1–100 characters), email, and password (15–128 characters)
twice when prompted for the password. All input, including name and email, is hidden
to keep buffered multiline pastes from echoing secrets. Ctrl+C or end-of-input cancels
input. Unexpected command-line arguments are rejected.
Repeat for a second email. The command allows at most two administrators per database.
Never put passwords in shell arguments. The commands require database access and do
not create a browser session or expose an HTTP endpoint.

To reset one administrator's password, run `npm run admin:reset-password` and enter
the email and new password twice when prompted. A successful reset revokes that
administrator's sessions. Creation and reset each write a SYSTEM event in the same
transaction. A failed audit write rolls the operation back.

Run `npm test` against the isolated local test database. The admin integration test
requires an empty admin_accounts table and removes only its own synthetic fixtures.

## Administrative session infrastructure (BACK-03)

`adminSessions(pool)` implements session creation/rotation, read-only lookup,
activity updates and idempotent revocation. Creation rechecks the verified password
hash under the same account row lock as password reset. Sessions expire after eight
hours or fifteen idle minutes, using database wall-clock time. Rotation revokes only
the previous session belonging to the same administrator, in the insert transaction.
All admin session operations use transaction-local lock (5s) and statement (10s)
timeouts. The shared API pool bounds connection acquisition at 10s; these are
individual limits, not an end-to-end HTTP deadline.

`requireAdmin` updates activity; `requireAdminReadOnly` checks without extending idle
lifetime (used by `/api/v1/admin/auth/me`). Both accept only `pf_admin_session`, return public admin
fields in `res.locals.admin`, and reject psychologist sessions. Cookie options use
HttpOnly, SameSite=Strict, Secure in production and Path=/api/v1/admin. Setting adds
`maxAge: adminMaxAge`; clearing uses the base options without maxAge.

See [implementation and verification](../docs/admin-backend/BACK-03.md).

## Administrative authentication API (BACK-04)

`POST /api/v1/admin/auth/login` accepts the strict email/password login schema and
returns `{ admin: { id, email, displayName, role: 'ADMIN' } }`. Only CLI-provisioned
admin_accounts can sign in. The server verifies Argon2, stores only a fresh token's
hash, rechecks the password hash under the account lock and sets `pf_admin_session`
after commit. Unknown email and wrong password have the same credentials error.

`GET /api/v1/admin/auth/me` returns the same DTO without extending idle lifetime.
`POST /api/v1/admin/auth/logout` requires no body, revokes the presented admin
session and clears only its cookie. Repeated logout succeeds; database errors
return 500 without clearing the cookie. Psychologist sessions remain independent.

All admin responses use `Cache-Control: no-store`. POST requires exact APP_ORIGIN;
login requires JSON up to 16 KiB and has its own limit of 20 attempts per IP per
15 minutes. Only the matching POST route consumes the login budget; unrelated
methods and subpaths do not. Unsupported JSON charset or Content-Encoding returns
415. If APP_ORIGIN is missing, auth POST requests are denied even when app is used
without the standard server entry point. There is no public administrative registration route.

Use [admin-auth.http](admin-auth.http) with private HTTP-client variables `adminEmail`
and `adminPassword`, or the documented routes in Swagger. Never commit credentials
or the cookie jar. The React admin UI is not implemented yet.

`npm test` runs files sequentially because administrative fixtures share a database
and the two-account limit; concurrency scenarios inside each test still run in parallel.

## Diagnostic action audit (BACK-05)

Known authentication requests create one best-effort audit event after the response
finishes. Use X-Request-Id to correlate a response with audit_logs. Events contain
only action, authenticated actor/resource IDs, status, outcome, allowlisted error
code and server request ID. Passwords, tokens, hashes, email, IP, query strings,
headers, request/response bodies and therapeutic content are excluded.

HTTP audit failures log only `audit_write_failed` and request ID and do not change
the response. An independent pool (max 2 connections, 1s acquisition, 500ms lock
timeout, 2s statement timeout) prevents blocked audit inserts from exhausting the
application pool. Idle audit connection errors log only `audit_connection_failed`.
At most 100 background records may be pending; overflow is dropped
with the same diagnostic. This is a learning-environment diagnostic log, not a
durable delivery guarantee. CLI admin creation/reset audit remains transactional.

`npm run audit:cleanup` deletes records strictly older than 90 days in the configured
development/test database and prints a count. It only accepts local port 5432 and
the matching database/role: phychology_flow_dev/flow_app for development,
phychology_flow_test/flow_test_app for test. Remote hosts, URL query overrides,
other targets and production are rejected. Database and role are checked again
inside the deletion transaction. Verify the effective database before running.
Cleanup was not run against development data,
and no scheduled task was installed. Daily 03:00 UTC scheduling remains a deployment
step for the learning environment; the retention policy is not approved for real data.

## Exercise auth before the UI

Open `auth.http` in WebStorm. Create a private HTTP-client environment value named `authPassword`; do not commit it or a cookie jar. Run register, login, `/me`, logout, and `/me` in order. The example account uses a synthetic `.test` email.

Run API checks only with the isolated test database configured in `.env.test`:

```powershell
npm run typecheck
npm run typecheck:test
npm test
npm run build
```

The integration test refuses to run unless `NODE_ENV=test` and the connection is local, uses `flow_test_app`, and reaches `phychology_flow_test`. It deletes only test accounts created by that test run.

## Inspect safe records

In DBeaver or pgAdmin, connect to `localhost:5432` as `flow_app` and database `phychology_flow_dev`; use `flow_test_app` for the test database. Inspect only these columns:

```sql
SELECT id, email_normalized, display_name, role FROM users;
SELECT user_id, created_at, expires_at, revoked_at FROM auth_sessions;
```

Do not select or export password or session hashes.

On Windows, the official `argon2` package provides prebuilt binaries; other hosts may need native compilation with Python and Visual Studio C++ build tools. No system tools were installed for this project. See the [upstream Argon2 build requirements](https://github.com/ranisalt/node-argon2#before-installing).

## Administrator account list (BACK-06)

GET /api/v1/admin/accounts?page=1&limit=20&search=anna requires an active admin cookie and renews idle activity. Returns {items, page, limit, total}; each item contains only id, displayName, email, role, createdAt (ISO UTC). Literal case-insensitive search matches name/email; limit is at most 100. Invalid or repeated query parameters return 422. Count and items share a read-only repeatable snapshot. ADMIN_ACCOUNTS_VIEW excludes the search term. See docs/openapi.json and ../docs/admin-backend/BACK-06.md.

## Admin audit history (BACK-07)

`GET /api/v1/admin/audit-logs?action=ADMIN_LOGIN&outcome=FAILURE` requires an active admin session and renews idle activity.
Combine actorType, actorId, action, outcome, requestId, from and to. Times use UTC with seconds, optional 1–6 fractional digits and Z.
The interval includes from and excludes to. Unknown, repeated or invalid parameters return 422.
The response contains items, page (default 1), limit (default 50, maximum 100) and total.
Each request reads a single snapshot, newest events first. Fix to while paging because each successful read queues ADMIN_AUDIT_VIEW after the response.
