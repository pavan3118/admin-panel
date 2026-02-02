# Admin Panel — Orchestrator Contract

The **orchestrator** (smart-function Edge Function) is the **source of truth** for SOS lifecycle, RTC coordination, and ZEGOCLOUD token issuance. The admin panel must match this contract.

---

## 1. RTC: ZEGOCLOUD only

- Legacy WebRTC/mediasoup SFU is **disabled** in the orchestrator. RTC is **ZEGOCLOUD only**.
- Room ID format: `sos_<SOS_ID>` (underscore). Stream ID format: `sos_stream_<SOS_ID>`.
- Never use `sos-<uuid>` (hyphen) for ZEGO room ID.

---

## 2. ZEGO token (POST rtc/zego/token or action rtc/zego/token)

**Request body (from admin):**

- `sosId` (or `sos_id`) — **full 36-char UUID**. Orchestrator may resolve truncated (35-char) IDs.
- `userId` (or `user_id`) — admin/responder user ID (exact string from request; never invented).
- `role` — `"admin"` | `"user"` | `"responder"`.

**Response:**

- `token`, `expiresAt`, `room_id`, `roomId` (both `sos_<uuid>`).
- Admin must use `room_id` / `roomId` from this response for ZEGO join.

**Auth:** If `ORCHESTRATOR_AUTH_TOKEN` is set in the Edge Function, the request must include `Authorization: Bearer <token>` or `apikey: <token>`.

---

## 3. Active sessions (action get_active_sos)

**Request:** POST to smart-function with body `{ action: "get_active_sos" }` (optional `data: {}`).

**Response:** `{ success: true, active_sessions: [...], count }`

**Each session (orchestrator shape):**

- `sosId` — 36-char UUID (use for token request).
- `roomId` — `sos_<uuid>` (use for ZEGO join as-is).
- `userId`, `status`, `createdAt`, `lastHeartbeat`, `producerUserId`, `consumers`.

The admin panel calls `getActiveSessionsFromOrchestrator()` which uses this action and normalizes to `sos_id` / `room_id` for internal use.

---

## 4. Admin panel alignment

| Concern | Admin panel |
|--------|-------------|
| **Active stream list** | Prefer `getActiveSessionsFromOrchestrator()` (get_active_sos); fallback to `getActiveSOSStreams()` (DB). |
| **Token request** | `getZegoToken(sosId, userId)` with normalized full UUID; body `{ userId, role: 'admin', sosId }`. |
| **ZEGO join** | Use `room_id` / `roomId` from token response or from session; never `sos-<uuid>`. |
| **Canonical SOS ID** | Store `sosIdRaw` per stream from `session.sos_id` (orchestrator) when available; pass to LiveSosView and token. |

See [ADMIN_PANEL_ORCHESTRATOR_CHECKLIST.md](./ADMIN_PANEL_ORCHESTRATOR_CHECKLIST.md) for ID formats and verification checklist.
