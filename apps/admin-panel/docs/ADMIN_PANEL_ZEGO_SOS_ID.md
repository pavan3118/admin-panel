# Admin Panel: ZEGO Token sosId Must Be Full UUID

> **Master checklist:** See [ADMIN_PANEL_ORCHESTRATOR_CHECKLIST.md](./ADMIN_PANEL_ORCHESTRATOR_CHECKLIST.md) for the single source of truth (ID formats, token request, join flow, file reference).

## Rule

When the admin panel requests a ZEGO token (`POST rtc/zego/token` or smart-function with action `rtc/zego/token`), the orchestrator expects **sosId** to be the **full SOS UUID** (36 characters, e.g. `468f0cc8-ec89-4495-81dd-02a15a567a4d`).

If the admin sends a truncated ID (e.g. missing the first character: `68f0cc8-ec89-4495-81dd-02a15a567a4d`), the backend returns **404 "SOS not found"** and the Live Stream UI shows "Live stream unavailable".

## Room ID vs sosId

- **Room ID** for ZEGO must be `sos_<uuid>` (underscore). See `getZegoRoomId()` in `zegoAdminRTC.ts`.
- **sosId** in the token request body must be the **raw `<uuid>`** (no prefix). Use the full 36-character UUID.

## How We Avoid Truncation

We use a single normalizer: **`getRawSosId(sosId)`** in `zegoAdminRTC.ts`. It strips **exactly**:

| Prefix       | Length | Strip with        | Wrong (drops first char of UUID) |
|-------------|--------|-------------------|----------------------------------|
| `sos_stream_` | 11     | `id.slice(11)`    | `slice(12)` → drops first hex digit |
| `sos_`        | 4      | `id.slice(4)`     | —                                |
| `sos-`        | 4      | `id.slice(4)`     | `slice(5)` or `.replace('sos-4', '')` → drops first char |

- **Correct:** `streamKey.replace(/^sos-/, '')` or `streamKey.slice(4)` → full UUID.
- **Wrong:** `streamKey.slice(5)` or stripping `sos-4` → `68f0cc8-...` (35 chars) → 404.

All token and join flows use `getRawSosId()` before calling the orchestrator or ZEGO, so the token request always receives the full UUID.

## Where We Use It

- **LiveSosView:** `rawSosId = getRawSosId(sosId)`; passes `rawSosId` to `joinRoomAsViewer()`.
- **ZegoPlayerDashboard:** Passes `getRawSosId(selectedStream.zegoStreamId ?? selectedStream.id)` as `sosId` to `LiveSosView`.
- **joinRoomAsViewer:** `rawSosId = getRawSosId(sosId)`; uses it for room id and passes it to `doJoinRoomAsViewer` (token request uses this value).

## Backend Mitigation

The orchestrator may resolve a 35-character sosId (UUID with first character missing) to the full UUID when possible. Even so, the admin panel should send the full 36-character UUID.
