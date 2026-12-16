# REST API Reference

Base URL: `/api`

## Authentication (`/api/auth`)
- `POST /auth/register` — Register user + default personal workspace (`201`)
- `POST /auth/login` — Issue JWT access token + HTTP-only refresh cookie (`200`)
- `POST /auth/refresh` — Rotate refresh token (CSRF-protected, reuse-detected) (`200`)
- `POST /auth/logout` / `POST /auth/logout-all` — Revoke current or all refresh tokens
- `POST /auth/forgot-password` / `POST /auth/reset-password` — Tokenized password recovery
- `POST /auth/change-password` — Authenticated password rotation
- `GET /auth/me` / `PATCH /auth/profile` — Profile read/update

## Workspaces (`/api/workspaces`)
- `GET /workspaces`, `POST /workspaces`
- `GET/PATCH/DELETE /workspaces/:workspaceId` (`DELETE` requires `{ confirmName }`)
- `GET /workspaces/:workspaceId/members`, `POST /workspaces/:workspaceId/invitations`
- `PATCH /workspaces/:workspaceId/members/:userId/role`, `DELETE /workspaces/:workspaceId/members/:userId`
- `POST /workspaces/:workspaceId/leave`, `GET /workspaces/:workspaceId/activity`

## Workspace-Scoped Resources (`/api/workspaces/:workspaceId/...`)
- **Dashboard & Analytics**: `GET /dashboard`, `GET /analytics/export/monitoring`, `GET /analytics/export/incidents`
- **Endpoints**: `GET/POST /endpoints`, `GET/PATCH/DELETE /endpoints/:endpointId`, `POST /endpoints/:endpointId/duplicate|pause|resume|check`, `GET /monitoring/results`
- **API Tester**: `POST /tester/execute`, `GET/DELETE /tester/history`
- **Incidents & Diagnosis**: `GET /incidents`, `GET /incidents/:incidentId`, `POST /incidents/:incidentId/transition`, `POST /incidents/:incidentId/comments`, `POST /incidents/:incidentId/diagnose`, `GET /incidents/:incidentId/diagnoses`, `POST /diagnoses/:diagnosisId/feedback`
- **Anomalies**: `GET /anomalies`, `PATCH /anomalies/config/:endpointId`
- **Dependencies**: `GET /dependencies/graph`, `POST /dependencies/services`, `POST /dependencies/edges`, `GET /dependencies/services/:serviceId/blast-radius`
- **Knowledge Base**: `GET /knowledge/overview`, `GET/POST /knowledge/documents`, `POST /knowledge/documents/upload`, `GET/PATCH/DELETE /knowledge/documents/:documentId`, `POST /knowledge/documents/:documentId/reindex`, `GET /knowledge/incidents`, `GET /knowledge/jobs`, `POST /knowledge/jobs/:jobId/retry`
- **AI Assistant**: `GET/POST /assistant/conversations`, `GET/DELETE /assistant/conversations/:conversationId`, `POST /assistant/conversations/:conversationId/messages`
- **Notifications**: `GET /notifications`, `POST /notifications/:notificationId/read`, `POST /notifications/read-all`, `GET/PUT /notifications/settings`
- **Demo Controls (`DEMO_MODE=true` only)**: `GET /demo/state`, `POST /demo/cascade`, `POST /demo/service/:serviceKey`, `POST /demo/scenario/:scenario`
