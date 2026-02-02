# Admin Panel – Master Checklist (ZEGO / Orchestrator)

**Single source of truth** for admin panel ↔ orchestrator integration. See [ORCHESTRATOR_CONTRACT.md](./ORCHESTRATOR_CONTRACT.md) for the orchestrator contract (source of truth). Any format mismatch causes "SOS not found", "Live stream unavailable", or ZEGO token/join errors.

**RTC stack:** Admin panel uses **ZEGO Express SDK for Web** (SDK only, no UIKit). Token from Orchestrator (raw token); `loginRoom(roomID, token, user)` then `roomStreamUpdate` → `startPlayingStream(streamID)` returns `MediaStream` → `video.srcObject = stream`.

---

## 1. ID formats (orchestrator contract)

| What | Format | Example | Used where |
|------|--------|---------|------------|
| **sosId** (UUID only) | 36-char UUID, no prefix | `468f0cc8-ec89-4495-81dd-02a15a567a4d` | Request bodies: `sosId`, `sos_id` |
| **Room ID** (ZEGO) | `sos_` + UUID (underscore) | `sos_468f0cc8-ec89-4495-81dd-02a15a567a4d` | ZEGO join room, token response `room_id` |
| **Stream ID** (ZEGO) | `sos_stream_` + UUID | `sos_stream_468f0cc8-ec89-4495-81dd-02a15a567a4d` | ZEGO stream (backend-derived) |

- **Never** use `sos-<uuid>` (hyphen) for ZEGO room ID — only `sos_<uuid>` (underscore).
- **Never** send a truncated sosId (e.g. 35 chars) in request bodies — always full 36-char UUID.

**Code:** `src/lib/services/zegoAdminRTC.ts` — `getRawSosId()`, `getZegoRoomId()`, `getZegoStreamId()`.

---

## 2. Getting active streams (GET /sos/active or action get_active_sos)

**Response shape (per session):**

```ts
{
  sosId: string,      // or sos_id — 36-char UUID. USE THIS for token request and as canonical ID
  roomId: string,     // or room_id — "sos_<uuid>". USE THIS for ZEGO joinRoom (do not transform)
  userId: string,
  status: "ACTIVE",
  createdAt: string,
  lastHeartbeat: string,
  producerUserId: string | null,
  consumers: string[],
}
```

**Admin panel must:**

- Store and use **`sosId`** (or `session.sos_id`) when calling `getZegoToken` / `rtc/zego/token`. Do not derive sosId from `roomId` with a wrong strip (see §4).
- Use **`roomId`** (or `session.room_id`) exactly as returned when joining the ZEGO room (do not replace `sos_` with `sos-`).

**Code:**

- `src/lib/services/orchestratorAPI.ts` — `getActiveSOSStreams()`, `getSOSStreamInfo(sosId)` (DB: `sos_id`, `room_id`).
- `src/components/admin/ZegoPlayerDashboard.tsx` — stream list from sessions; uses `session.sos_id` and `session.room_id`; passes `mediaSoupRoomId: session.room_id` and `getRawSosId(...)` for LiveSosView.

---

## 3. ZEGO token request (POST rtc/zego/token or smart-function action rtc/zego/token)

**Request body must include:**

```ts
{
  sosId: string,   // or sos_id — MUST be full 36-char UUID (e.g. session.sosId from §2)
  userId: string,  // or user_id — admin/responder user UUID
  role: string,    // "admin" | "responder" | "user"
}
```

**Admin panel must:**

- Pass **sosId** = full UUID. Prefer `session.sosId` from active sessions. If you build it from a string like `sos-<uuid>` or `sos_<uuid>`, strip the prefix correctly (see §4).
- Do **not** pass `roomId` in the token request body; the backend returns `room_id` in the token response. Use that returned `room_id` for ZEGO join.

**Token response includes:**

```ts
{ token: string, expiresAt?: number, room_id?: string, roomId?: string }
```

Use **`room_id`** (or `roomId`) from this response for ZEGO `joinRoom` — it will be `sos_<uuid>`.

**Code:**

- `src/lib/services/orchestratorAPI.ts` — `getZegoToken(sosId, userId)`. Normalizes sosId via `normalizeSosIdForToken()` before sending (full UUID). Sends `{ userId, role: 'admin', sosId: normalizedSosId }`.
- `src/lib/services/zegoAdminRTC.ts` — `getZegoKitToken()` calls orchestrator when `useOrchestratorForToken && sosId`; uses response `room_id`/`roomId` for Kit Token and join. `doJoinRoomAsViewer()` uses `tokenResult.roomId ?? options.roomId ?? fallbackRoomID`; only converts `sos-` → `sos_` when value is wrong (never overwrites correct `sos_<uuid>` from API).

---

## 4. Deriving sosId from a prefixed key (common bug)

If you have a key that looks like `sos-468f0cc8-...` or `sos_468f0cc8-...` and you must get the UUID:

| Prefix | Length | Correct strip | Wrong (drops first char of UUID) |
|--------|--------|----------------|-----------------------------------|
| `sos-` | 4 | `key.slice(4)` or `key.replace(/^sos-/, '')` | `key.slice(5)` |
| `sos_` | 4 | `key.slice(4)` or `key.replace(/^sos_/, '')` | `key.slice(5)` |
| `sos_stream_` | 11 | `key.slice(11)` | `key.slice(12)` |

**Rule:** Strip exactly the prefix. If you strip 5 chars for `sos-` you drop the first character of the UUID (e.g. `468f0cc8-...` → `68f0cc8-...`) and the backend returns "SOS not found".

**Best practice:** Do not derive sosId from roomId/streamKey in the token path. Use the `sosId` from the active-sessions response (or state set from it). When you must derive, use `getRawSosId()` in `zegoAdminRTC.ts`.

**Code:** `src/lib/services/zegoAdminRTC.ts` — `getRawSosId(sosId)`. Also `orchestratorAPI.ts` — `normalizeSosIdForToken(sosId)` (same logic, no circular import). **No `.slice(5)` or `.slice(12)` anywhere in admin panel.**

---

## 5. End-to-end admin flow (Live Stream)

1. **Fetch active sessions**  
   Call orchestrator / DB: `getActiveSOSStreams()` or `getSOSStreamInfo(sosId)`. Get list of `{ sos_id, room_id, ... }`.

2. **User selects a stream**  
   Store the **selected stream** (and thus `sos_id` / `room_id` from that session when available). Display key `sos-<uuid>` is UI-only — never sent to ZEGO.

3. **Request ZEGO token**  
   POST `rtc/zego/token` with:
   - `sosId`: **full UUID** (e.g. `getRawSosId(selectedStream.zegoStreamId ?? selectedStream.id)` or `session.sos_id`).
   - `userId`: current admin user ID.
   - `role`: `"admin"`.

4. **Join ZEGO room**  
   Use **token response `room_id`** (or the session’s `room_id` — same value `sos_<uuid>`) for ZEGO joinRoom. Do not use `sos-<uuid>`.

5. **Display stream**  
   ZEGO SDK as viewer; subscribe to streams in the room (e.g. `sos_stream_<uuid>`).

**Code:**

- **Stream list & selection:** `ZegoPlayerDashboard.tsx` — `loadRealData()`, `handleStreamClick`, `selectedStream`, `LiveSosView` with `sosId={getRawSosId(selectedStream.zegoStreamId ?? selectedStream.id)}`, `initialRoomId={selectedStream.mediaSoupRoomId}`.
- **Token:** `orchestratorAPI.getZegoToken(sosId, userId)` → `zegoAdminRTC.getZegoKitToken(..., sosId)`.
- **Join:** `zegoAdminRTC.joinRoomAsViewer(rawSosId, { roomId: roomIdFromOrchestrator, ... })` → `doJoinRoomAsViewer()` uses token response `roomId` or `options.roomId` (from session/API).

---

## 6. Quick verification checklist

- [x] Token request body uses **36-char UUID** for `sosId` (normalized in `orchestratorAPI.getZegoToken` and via `getRawSosId` in callers).
- [x] Nowhere do we use **`.slice(5)`** or **`.slice(12)`** when deriving sosId from a key.
- [x] ZEGO **room ID** is always **`sos_<uuid>`** (underscore); we only convert `sos-` → `sos_` when the value is wrong (we never overwrite a correct `sos_<uuid>` from API).
- [x] We use **`room_id`** / **`roomId`** from token response or from active-sessions for **joinRoom** (`zegoAdminRTC.doJoinRoomAsViewer`).
- [x] We do **not** overwrite or “normalize” a correct `sos_<uuid>` from the API; we only fix hyphen to underscore for ZEGO.

---

## 7. Backend mitigation (already in place)

The orchestrator **resolves** a 35-character sosId (truncated UUID) to the full UUID when possible. The admin panel still sends the full UUID to avoid edge cases and 403s for cancelled SOS.

---

## 8. File reference (admin panel)

| Role | File | Functions / usage |
|------|------|-------------------|
| **Active stream list** | `src/components/admin/ZegoPlayerDashboard.tsx` | `loadRealData()`, streams from `getActiveSOSStreams()` + alerts; `session.sos_id`, `session.room_id`; `mediaSoupRoomId`, `zegoStreamId`; `handleStreamClick`, `selectedStream`. |
| **Stream selection → Live view** | Same + `src/components/admin/LiveSosView.tsx` | `sosId={getRawSosId(selectedStream.zegoStreamId ?? selectedStream.id)}`, `initialRoomId={selectedStream.mediaSoupRoomId}`; `joinRoomAsViewer(rawSosId, { roomId: roomIdFromOrchestrator })`. |
| **ZEGO token request** | `src/lib/services/orchestratorAPI.ts` | `getZegoToken(sosId, userId)` — normalizes sosId with `normalizeSosIdForToken()`; body `{ userId, role: 'admin', sosId }`. |
| **ZEGO join + token usage** | `src/lib/services/zegoAdminRTC.ts` | `getZegoKitToken({ sosId, roomID, userID, userName })` → orchestrator; `doJoinRoomAsViewer(sosId, ...)` uses token response `roomId` for join; `getRawSosId`, `getZegoRoomId`, `getZegoStreamId`. |
