# Why admin cannot see the live stream (checklist)

| What you see | Cause | Fix (section below) |
|--------------|--------|----------------------|
| **"Live stream unavailable"** / "ZEGOCLOUD token unavailable" | Token request fails (401, 404, 403, or network). | **§0** – Fix auth (ORCHESTRATOR_AUTH_TOKEN), valid sosId, active SOS; check Network tab. |
| **【ZEGOCLOUD】kitToken error** (but token API returns 200) | UIKit expects a **Kit Token**, not the raw token. | **§1** – Call `generateKitTokenForProduction(appID, token, room_id, userID, userName)` and pass **kitToken** to `create()` / `joinRoomAsViewer()`. |
| **kitToken error** and you use `sos-<uuid>` for room | Room ID must be `sos_<uuid>` (underscore). | **§2** – Use `room_id` or `roomId` from the token response; never build `"sos-" + sosId`. |

Orchestrator logs show tokens generated correctly (`[RTC] Token generated`, `roomId: "sos_<uuid>"`). If admin still cannot see the stream, the issue is in the **admin panel**: token request auth (§0), Kit Token (§1), or room ID format (§2).

---

## §0 – Token request failing ("Live stream unavailable")

- **URL:** `https://<project>.supabase.co/functions/v1/smart-function` (POST).
- **Body:** `{ "action": "rtc/zego/token", "event": "rtc/zego/token", "userId": "<admin_user_id>", "role": "admin", "sosId": "<sos_uuid>" }`.
- **401:** Backend has `ORCHESTRATOR_AUTH_TOKEN` set → set same value as `VITE_ORCHESTRATOR_AUTH_TOKEN` in admin `.env`, or leave the secret unset (dev).
- **404 / 403:** Use a valid, **active** SOS; 404 = SOS not found, 403 = SOS ended/cancelled.
- **Network:** Check browser Network tab for the request to `smart-function`; status 200 and body with `token`, `room_id`, `roomId`.

## §1 – Kit Token (UIKit does not accept raw token)

- Backend returns **raw token**. ZEGO Live Streaming Kit expects a **Kit Token** from `ZegoUIKitPrebuilt.generateKitTokenForProduction(appID, token, roomID, userID, userName)`.
- Admin panel must call that with `room_id`/`roomId` from the token response, then pass the returned **kitToken** to `ZegoUIKitPrebuilt.create(kitToken)` (not the raw token).
- **If token API returns 200 but you still see "Live stream unavailable":** usually **VITE_ZEGO_APP_ID** is missing. Add `VITE_ZEGO_APP_ID=1813988462` to `.env` or `.env.local` and restart the dev server. The panel needs this to build the Kit Token from the raw token.
- See: [ZEGO Live Streaming Kit – Authentication and Kit Token](https://www.zegocloud.com/docs/uikit/live-streaming-kit-web/authentication-and-kit-token).

## §2 – Room ID format (sos_ not sos-)

- **Correct:** `sos_<uuid>` (underscore). **Wrong:** `sos-<uuid>` (hyphen).
- Use `room_id` or `roomId` from the **token response** when calling ZEGO join and when generating the Kit Token.
- Do **not** use stream list display id (`sos-<uuid>`) or `"sos-" + sosId` for join.

---

## §3 – CONNECTED but "Waiting for live stream..." (no video)

- Admin is in the room (CONNECTED) but ZEGO shows "Waiting for live stream..." when **no host is publishing** in that room.
- **Cause:** The **user/victim app** must join the **same ZEGO room** (`sos_<SOS_ID>`) as **Host** and **publish camera + microphone**. If the user app never joins, or joins as audience, or the SOS was cancelled so they left, the admin will see no video.
- **Orchestrator:** If you see `[Orchestrator] SOS cancelled: <sos_id>` in logs, that SOS ended — no stream to view.
- **"No video signal" overlay:** If the admin panel shows "Stream playing" but the video has no dimensions (e.g. host left or SOS cancelled), an overlay appears after ~3s: "No video signal — host may have left or SOS was cancelled." Check Orchestrator logs for "SOS cancelled".
- **WebSocket "closed before connection":** React Strict Mode can double-mount and tear down the first join; the admin panel uses a join-in-progress lock and same-room check so we do not call joinRoom twice ("joinRoom repeat").
- **Stream ID:** Use **room** `sos_<uuid>` and, for subscribe/play, **stream** `sos_stream_<sos_id>` — not `sos-<uuid>`. See [ADMIN_PANEL_ZEGO_ROOM_AND_STREAM_ID.md](./ADMIN_PANEL_ZEGO_ROOM_AND_STREAM_ID.md) §3 (stream publishing but admin doesn’t see video, timing, Flutter publish).
- **Diagnostic:** After calling play, the admin panel logs `[LiveSosView] No video signal after play:` (hasSrcObject, videoWidth, readyState) if the video element has no stream or dimensions. If you see `hasSrcObject: false` or `videoWidth: 0`, the Flutter app is likely not publishing video to that stream ID, or the stream ended.
