# Admin Panel — ZEGO Room ID & Stream ID (reference)

Use these IDs consistently so the admin viewer and the user/victim app (Flutter) are in the same room and the admin can see the published stream.

---

## §1. Room ID (join room)

| Format | Use |
|--------|-----|
| **Correct** | `sos_<SOS_ID>` (underscore), e.g. `sos_53f3a05a-d476-422a-9e6a-f4016aa5dae7` |
| **Wrong** | `sos-<uuid>` (hyphen) — causes kitToken/join errors |

- **Admin:** Joins with room ID from token response (`room_id` / `roomId`) or `getZegoRoomId(sosId)`.
- **User/Flutter:** Joins the **same** room `sos_<SOS_ID>` as Host and publishes.
- **Backend:** Returns `room_id` / `roomId` = `sos_<uuid>` in the token response.

---

## §2. Stream ID (publish / subscribe)

| Format | Use |
|--------|-----|
| **Correct** | `sos_stream_<SOS_ID>`, e.g. `sos_stream_53f3a05a-d476-422a-9e6a-f4016aa5dae7` |
| **Wrong** | `sos-<uuid>` — display-only list id; **do not** use for ZEGO subscribe/play |

- **Admin:** Does **not** pass a stream ID to the UIKit for join (Audience auto-subscribes to streams in the room). Internal stream list can use display id `sos-<uuid>`; for any ZEGO subscribe/play logic use `getZegoStreamId(sosId)` → `sos_stream_<sos_id>`.
- **User/Flutter:** Publish using the **backend’s** stream ID: `stream_id` / `streamId` = `sos_stream_<sos_id>` from the orchestrator RTC config.
- **Backend:** Returns `stream_id` / `streamId` = `sos_stream_<sos_id>` in RTC config so Flutter and admin agree.

If the admin panel ever used `selectedStreamId: 'sos-50e13532-...'` to choose which ZEGO stream to play, ZEGO would not find a stream with that ID. Use the room’s stream list or `sos_stream_<sos_id>` for playback.

---

## §3. Stream is publishing but admin doesn’t see video

Most likely causes and fixes:

1. **Same room on both sides**  
   Admin and user must use the **same** room: `sos_<uuid>`. Check token response and join config.

2. **Correct stream ID for publish and subscribe**  
   - Publish (Flutter): use `sos_stream_<sos_id>` from backend.  
   - Subscribe/play (admin): use stream list from the room or `sos_stream_<sos_id>` — **not** `sos-<uuid>`.

3. **No joinRoom repeat**  
   The admin must not call `joinRoom` when it’s already in the same room (avoids "【ZEGOCLOUD】joinRoom repeat !!" and broken viewer state).  
   - Before calling `joinRoom` / `joinRoomAsViewer`, check if already in the same `roomID`; if yes, don’t call join again (or leave first, then join once).  
   - Avoid double-mount / double-effect (e.g. React Strict Mode) triggering join twice for the same SOS (use a join-in-progress lock and same-room check).

4. **Timing**  
   Admin should already be on the Live Stream page for that SOS and **joined to the room** before or as soon as the user starts publishing. If the admin joins only after the user has stopped publishing, there will be no stream to show.  
   Have the user publish for 10–20 seconds with the admin already on the Live Stream tab for that SOS.

**Fix order:** (1) Fix joinRoom repeat, (2) Use correct stream ID (`sos_stream_<sos_id>`) and room ID (`sos_<uuid>`), (3) Re-test with admin on Live Stream and user publishing for 10–20 seconds.

---

## §4. Flutter: publish with the backend’s stream ID

The orchestrator returns `stream_id` / `streamId` = `sos_stream_<sos_id>` in the RTC config.

- **Fix:** In the Flutter app, start publishing using that stream ID (e.g. `sos_stream_53f3a05a-d476-422a-9e6a-f4016aa5dae7`). Then the admin viewer (using room streams or `sos_stream_<sos_id>`) can see it.

---

## Helpers (admin panel)

- `getZegoRoomId(sosId)` → `sos_<sos_id>` (normalizes `sos-` to `sos_`).
- `getZegoStreamId(sosId)` → `sos_stream_<sos_id>` (for ZEGO stream reference; do not use `sos-<uuid>` for playback).
