# Authentication API

The machine-readable OpenAPI 3.1 contract is [openapi.json](./openapi.json). It covers the health endpoint and all four auth routes, including request schemas, response statuses, error bodies, and the `pf_session` cookie. Update it alongside this guide whenever the HTTP contract changes.

Base path: `/api/v1/auth`. Requests and responses use JSON. All auth responses carry `Cache-Control: no-store`. State-changing POST requests require the exact configured `APP_ORIGIN`.

| Method | Path | Success | Notes |
| --- | --- | --- | --- |
| POST | `/register` | `201 { user }` | Creates only a psychologist account; does not create a session |
| POST | `/login` | `200 { user }` | Sets the opaque `pf_session` HttpOnly cookie |
| GET | `/me` | `200 { user }` | Requires a live, unrevoked session |
| POST | `/logout` | `204` | Revokes the presented session; repeat logout is safe |

The public `user` DTO contains only `id`, `displayName`, `email`, and `role`. Email is trimmed and lowercased on both registration and login. Passwords are accepted at 15–128 characters and are never normalized. Registration rejects unknown fields, including client-supplied roles.

Passwords use Argon2id. Session tokens are 32 random bytes; only their SHA-256 hash is stored. A session expires after 24 hours and is checked on every `/me` request. Login's old-session revocation and new-session insertion share one PostgreSQL transaction; the cookie is issued only after commit.

Expected errors use `{ "error": { "code", "message", "fields?" } }`. Invalid fields return `422`; duplicate normalized email returns `409`; bad credentials return the same `401` for unknown email and wrong password; unauthenticated sessions return `401`; forbidden Origin returns `403`; unsupported content type returns `415`; malformed JSON returns `400`; request bodies above 16 KiB return `413`; rate limits return `429`; unexpected failures return a neutral `500`.
