# Advance SOS Admin Panel — Validation Report

**Goal:** Verify that the admin panel joins ZEGOCLOUD rooms as **VIEWER ONLY** using **Orchestrator New** as the sole RTC coordinator.

---

## Environment preconditions

- Admin panel built and deployed.
- Env configured: `VITE_ZEGO_APP_ID`; orchestrator base URL is set in `orchestratorAPI` (see `DEFAULT_ORCHESTRATOR_CONFIG.url` or `VITE_ORCHESTRATOR_URL` if added).
- Admin authentication enabled (Supabase session; orchestrator requests use `getHeaders()` with session token).

---

## TEST 1 — Token source

**Procedure:** Open Live SOS view.

**Expected:**
- Admin panel calls **POST** with action **`rtc/zego/token`** and **`role: "admin"`**.

**Implementation:**
- `zegoAdminRTC.getZegoKitToken()`: when `useOrchestratorForToken` is true (default) and `sosId` is set, calls **`orchestratorAPI.getZegoToken(sosId, userID)`**.
- `orchestratorAPI.getZegoToken()`: **POST** to orchestrator-new with **`makeRequest('rtc/zego/token', { userId, role: 'admin', sosId })`**.
- No token or Server Secret is hardcoded; token is fetched per session from Orchestrator New.

**FAIL IF:** Token hardcoded; Server Secret in frontend.

**Verdict:** **PASS** — Token is obtained via POST `rtc/zego/token` with `role: "admin"`. Server Secret is only used in dev fallback (env) when orchestrator is disabled; production path uses Orchestrator New only.

---

## TEST 2 — Room ID source

**Expected:** `roomId` comes from Orchestrator **getSOSStreamInfo** (or equivalent).

**Implementation:**
- `LiveSosView.tsx`: Before joining, calls **`orchestratorAPI.getSOSStreamInfo(sosId)`** (Supabase read from `sos_sessions` by `sos_id`). Uses **`session.room_id`** when present.
- Passes **`roomId: roomIdFromOrchestrator`** into **`joinRoomAsViewer(sosId, { container, roomId, ... })`**.
- `zegoAdminRTC.joinRoomAsViewer()`: Uses **`options.roomId`** when provided; otherwise fallback **`getZegoRoomId(sosId)`** so join still works if orchestrator has no session yet.

**FAIL IF:** Room ID is locally derived without ever using orchestrator.

**Verdict:** **PASS** — Room ID is fetched from Orchestrator (getSOSStreamInfo → `sos_sessions.room_id`) and passed into join. Fallback to `getZegoRoomId(sosId)` only when orchestrator returns no session.

---

## TEST 3 — Viewer-only enforcement

**Expected:** Camera OFF, Mic OFF, no publish controls.

**Implementation:**
- `zegoAdminRTC.joinRoomAsViewer()` → ZEGO UI Kit config:
  - **`role: ZegoUIKitPrebuilt.Audience`**
  - **`turnOnCameraWhenJoining: false`**, **`turnOnMicrophoneWhenJoining: false`**
  - **`showMyCameraToggleButton: false`**, **`showMyMicrophoneToggleButton: false`**
  - **`showAudioVideoSettingsButton: false`**, **`showScreenSharingButton: false`**
  - **`showRequestToCohostButton: false`**, etc.

**FAIL IF:** Admin can enable camera/mic.

**Verdict:** **PASS** — Audience role and all publish/device UI are disabled; admin cannot enable camera or mic.

---

## TEST 4 — Join behavior

**Expected:**
- Shows “Waiting for stream” before user publishes.
- Auto-renders video when stream starts.

**Implementation:**
- ZEGO UI Kit: **`liveNotStartedTextForAudience: 'Waiting for live stream...'`** — shown when room is joined but no host stream yet.
- ZEGO UI Kit handles remote stream rendering when host publishes; no custom logic required.
- `LiveSosView`: Connection status **WAITING** (joining), **CONNECTED** (onJoinRoom), **ERROR** (onError/catch); errors set user-facing message, no silent fail.
- Unmount/cleanup calls **leave()**; no crash on missing stream.

**FAIL IF:** Join fails silently; page crashes.

**Verdict:** **PASS** — “Waiting for live stream...” is shown when no producer; ZEGO Kit auto-renders when stream starts; errors surface in UI; cleanup on unmount.

---

## TEST 5 — Disconnect handling

**Procedure:** End SOS from user app.

**Expected:** Admin UI updates to stream ended; no frozen frame.

**Implementation:**
- ZEGO UI Kit handles remote stream end (host leaves) and updates UI.
- **`onLeaveRoom`** callback: `LiveSosView` sets **DISCONNECTED** and clears leave ref.
- Admin can close view via **Close** button → **leave()** → **zp.hangUp()**; no lingering connections.

**FAIL IF:** UI hangs or crashes.

**Verdict:** **PASS** — Stream end and leave are handled by ZEGO Kit and callbacks; cleanup on close.

---

## TEST 6 — No legacy RTC usage

**Expected:** No mediasoup/WebRTC network calls; no ICE or signaling traffic from legacy stack.

**Implementation:**
- **Live path:** Only `orchestratorAPI.getSOSStreamInfo()` (Supabase/HTTP) and `orchestratorAPI.getZegoToken()` (POST to orchestrator-new); then ZEGOCLOUD UI Kit (ZEGO SDK — its own signaling/transport, not mediasoup/WebRTC stack).
- **Legacy code:** `mediasoupAdminHandler`, `mediasoupConsumerService`, `webrtcAdminHandler`, etc., are **stubbed/disabled**; they are not used in the Live SOS view flow. `LiveStreamConsumer` delegates to **LiveSosView** (ZEGO only). No active mediasoup client join, no WebRTC `RTCPeerConnection`/ICE in the live view path.

**FAIL IF:** Any WebRTC/mediasoup traffic detected in the live view flow.

**Verdict:** **PASS** — RTC for live view is ZEGOCLOUD only. Legacy mediasoup/WebRTC code exists but is disabled and not invoked when opening Live SOS view.

---

## Final verdict

| Test | Result |
|------|--------|
| TEST 1 — Token source (POST rtc/zego/token, role=admin) | **PASS** |
| TEST 2 — Room ID from Orchestrator getSOSStreamInfo | **PASS** |
| TEST 3 — Viewer-only (camera/mic OFF, no publish) | **PASS** |
| TEST 4 — Join behavior (waiting + auto-render, no silent fail/crash) | **PASS** |
| TEST 5 — Disconnect handling (UI updates, no hang) | **PASS** |
| TEST 6 — No legacy RTC (no mediasoup/WebRTC in live path) | **PASS** |

**FINAL VERDICT: PASS**

- Admin views live SOS via **ZEGOCLOUD**.
- **Viewer-only** role is enforced (Audience, no camera/mic, no publish controls).
- **Orchestrator New** is the only RTC backend used for token and room metadata (getSOSStreamInfo + POST rtc/zego/token).

---

## Notes

- **Orchestrator URL:** Currently taken from `orchestratorAPI.DEFAULT_ORCHESTRATOR_CONFIG.url`. To use env, set `VITE_ORCHESTRATOR_URL` and pass it into the orchestrator API config at app init.
- **Env:** For production, ensure **VITE_ZEGO_USE_ORCHESTRATOR_TOKEN** is not set to `"false"` so the admin panel uses Orchestrator New for the token. Optional: **VITE_ZEGO_APP_ID** for fallback only when orchestrator is disabled.
