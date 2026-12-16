# Security Architecture

## 1. Authentication & Session Security
- **Password Hashing**: `bcrypt` with cost factor 10 (`password_hash` is never serialized in any API response).
- **Short-Lived JWT Access Tokens**: Signed with `JWT_ACCESS_SECRET` (default 15m TTL).
- **Refresh Token Rotation & Reuse Detection**: Refresh tokens are stored in `httpOnly`, `sameSite=lax` cookies and persisted as SHA-256 hashes in MySQL `refresh_tokens`. Rotating a refresh token marks the previous token revoked; presenting an already-revoked token revokes the entire `family_id`.
- **CSRF Protection**: Enforces `Origin` verification and `X-CSRF-Token` / `X-Requested-With: APIWatch` validation on cookie-authenticated endpoints.
- **Rate Limiting**: Dedicated rate limiters on `/api/auth/login`, `/api/auth/register`, `/api/auth/forgot-password`, general `/api`, and `/diagnose` + `/assistant` AI routes.

## 2. Role-Based Access Control (RBAC) & Workspace Isolation
- Every workspace route runs `authenticate` followed by `requireWorkspaceAccess(requiredPermission)` which verifies membership in `workspace_members` directly from MySQL.
- Roles (`ADMIN`, `DEVELOPER`, `VIEWER`) are enforced on both backend endpoints and frontend UI actions.
- Final workspace admin protection prevents removing or demoting the last `ADMIN` in a workspace.

## 3. Outbound SSRF Protection (`server/src/utils/ssrfGuard.js`)
- Permits only `http:` and `https:` protocols and rejects embedded URL credentials (`user:pass@host`).
- Blocks unsafe infrastructure/database ports (e.g., `22`, `3306`, `5432`, `6379`, `8000`, `27017`).
- Blocks loopback (`127.0.0.0/8`, `::1`), RFC1918 private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local / cloud metadata (`169.254.0.0/16`), CGNAT, and IPv6 ULA (`fc00::/7`, `fe80::/10`) + IPv4-mapped IPv6 (`::ffff:127.0.0.1`).
- Resolves DNS prior to request execution and fails closed if DNS lookup fails.
- Redirects are disabled (`redirect: "manual"`).
- Controlled Demo Isolation: Only when `DEMO_MODE=true` and `ALLOW_DEMO_LOCALHOST=true`, requests targeting `DEMO_API_URL` `/api/*` routes are permitted without relaxing production SSRF checks.

## 4. Credential Encryption & Log Redaction
- Endpoint auth secrets (`BEARER`, `API_KEY`, `BASIC`) and secret headers are encrypted at rest with **AES-256-GCM** (`ENCRYPTION_KEY`) and masked in all API responses.
- Pino logger redacts `authorization`, `cookie`, `password`, `token`, `apiKey`, and `authConfig`.
- Returned HTML/JS from monitored endpoints or the API Tester is never executed in the browser.
