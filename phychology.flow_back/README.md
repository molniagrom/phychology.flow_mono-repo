# Local API setup

## Swagger UI in the browser

Start the API with `npm run dev` in this folder (Node.js 24), then start the frontend with `npm run dev` in `../phychology.flow_front`. Open **http://localhost:5173/api/docs/**. The Vite `/api` proxy forwards both Swagger assets and API calls to port 3000. Use `localhost` consistently. `APP_ORIGIN` must be `http://localhost:5173` for this local setup.

Expand an operation, click **Try it out**, edit the JSON, then click **Execute**. For registration choose a synthetic `.test` email and your own temporary password of 15–128 characters. Register, then login with the same credentials, call `/me`, logout, and call `/me` again (401 expected). The browser stores and sends the HttpOnly session cookie automatically; do not paste tokens into **Authorize**. Requests affect the database configured for the running API and count toward its rate limits.

The raw contract is served at `/api/docs/openapi.json`. Opening the UI directly at http://localhost:3000/api/docs/ works for reading, but auth POSTs from that origin are rejected by the configured Origin protection. The UI uses local npm assets and disables the external Swagger validator. When running compiled code, keep `docs/openapi.json` alongside `dist/` in the API package.

The OpenAPI 3.1 contract for the current API is in [docs/openapi.json](docs/openapi.json). Open it with a Swagger/OpenAPI viewer to browse the five endpoints. It documents the existing routes; changing the document does not change API behavior. Keep it in sync with [docs/auth-api.md](docs/auth-api.md) and the integration tests.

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
