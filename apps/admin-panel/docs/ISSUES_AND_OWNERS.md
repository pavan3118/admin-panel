# Advance SOS — Issues and Who Fixes (Admin / User App / Orchestrator)

Based on Orchestrator logs, admin panel console logs, and Live Stream UI state.

---

## 1. "Waiting for live stream..." / No video in admin

| Item | Detail |
|------|--------|
| **Symptom** | Admin shows CONNECTED, room `sos_50e13532-dbbc-4dc4-9b32-7927eebcbb68`, but video area shows "Waiting for live stream..." and `videoElementSrcObject: 'NO_STREAM'`. |
| **Root cause** | No one is **publishing** to the ZEGO room. Admin is viewer-only and only receives; the user/victim app must join as **Host** and publish camera + mic. |
| **Who fixes** | **User App** |
| **Action** | Ensure the user/victim app, when an SOS is active, joins the same room `sos_<SOS_ID>` as **Host** (or equivalent publisher) and publishes camera and microphone. Admin cannot see video until the user app publishes. |

---

## 2. SOS cancelled vs token issued (timing / consistency)

| Item | Detail |
|------|--------|
| **Symptom** | Orchestrator log: `[Orchestrator] SOS cancelled: 50e13532-dbbc-4dc4-9b32-7927eebcbb68` (timestamp 1770011517224000). Earlier, admin received token and joined for the same SOS (admin request 1770011458685, response 200). UI still shows this SOS as "LIVE SOS" and CONNECTED. |
| **Root cause** | Either (a) SOS was cancelled **after** admin joined, or (b) cancellation is applied only to certain request types (e.g. `role: "user"`) and admin had already got a token with `role: "admin"` when the SOS was still active. So there is a timing/consistency gap: admin can stay "CONNECTED" in the room even after the SOS is cancelled. |
| **Who fixes** | **Orchestrator** (primary), **Admin** (optional UX) |
| **Orchestrator** | Ensure token issuance and SOS lifecycle are consistent: do not issue new tokens for cancelled/ended SOS (you may already do this for some roles). Optionally: provide a way for clients to know SOS status (e.g. webhook, polling, or token response field) so UI can reflect "cancelled" and stop showing as live. |
| **Admin** | Optional: periodically re-check SOS status (e.g. `getSOSStreamInfo` or a dedicated status API) and, if SOS is cancelled/ended, show "This SOS is no longer active" and disconnect from the room instead of staying CONNECTED. |

---

## 3. WebSocket closed before connection established

| Item | Detail |
|------|--------|
| **Symptom** | Console: `WebSocket connection to 'wss://accesshub-wss.coolfcloud.com/accesshub' failed: WebSocket is closed before the connection is established.` Stack points to ZEGO uikit and `joinRoomAsViewer` / `LiveSosView` effect. |
| **Root cause** | React Strict Mode double-mounts effects: first mount joins the room and starts the WebSocket; cleanup runs and calls `hangUp()` (closes socket); second mount runs and ZEGO may try to use or recreate a connection that was just closed. So one of the join cycles sees "closed before established." |
| **Who fixes** | **Admin Panel** |
| **Action** | Keep/verify the single-active-join logic in `zegoAdminRTC.ts` (same room = reuse, different room = leave then join). In `LiveSosView.tsx`, ensure cleanup does not call `leave()` when it's the "other" Strict Mode run (e.g. keep using `shouldLeaveRef` / only leave when the component is truly unmounting or `sosId` changes). If the warning persists and does not break functionality, it may be acceptable as a dev-mode artifact; document it and consider disabling Strict Mode for the RTC tree if needed. |

---

## 4. Permissions policy violation: unload

| Item | Detail |
|------|--------|
| **Symptom** | Console: `[Violation] Permissions policy violation: unload is not allowed in this document.` From ZEGO uikit: `_bindWindowListener` / `bindWindowListener` / `init`. |
| **Root cause** | ZEGOCLOUD UI Kit (or its SDK) registers an `unload` (or `beforeunload`) listener. In some embedding contexts (e.g. iframe, or site Permissions Policy), `unload` is disallowed, so the browser reports a violation. |
| **Who fixes** | **Admin Panel** (workaround), **ZEGOCLOUD** (fix in SDK) |
| **Admin** | Cannot remove the listener (it's inside the minified uikit). Options: (1) Document as known issue; (2) If the app is embedded in an iframe, add Permissions Policy to allow `unload` where possible; (3) Report to ZEGOCLOUD so they use a different API (e.g. `pagehide`) that is allowed. |
| **ZEGOCLOUD** | Prefer `pagehide` or other allowed APIs instead of `unload` to comply with Permissions Policy. |

---

## 5. No LIVE responders / Responders not sending location

| Item | Detail |
|------|--------|
| **Symptom** | Orchestrator: `No LIVE responders found for SOS: 50e13532-dbbc-4dc4-9b32-7927eebcbb68`, `Found 2 online responder(s), but none have recent location (< 30 minutes)`, `Responder ... is NOT LIVE (location updated 4073 minutes ago - too old)`. UI: "ACTIVE RESPONDERS: 0 available", "STATUS: DEGRADED", "POWER: UNSTABLE." |
| **Root cause** | Responders are either offline or not sending location updates within the last 30 minutes. Orchestrator correctly marks them as not LIVE. |
| **Who fixes** | **Orchestrator** (optional tuning), **Responder App / Responders** |
| **Orchestrator** | Optionally: document the "recent location" window (e.g. 30 min) and expose it as config; consider different thresholds for "LIVE" vs "available for dispatch." |
| **Responder App** | Ensure app sends location (and heartbeat) regularly when on duty; handle background/foreground and permissions so updates are not stopped. |
| **Responders** | Keep app open/on duty and allow location so "recent location" criteria are met. |

---

## 6. Auth check: role "user" vs role undefined

| Item | Detail |
|------|--------|
| **Symptom** | Some logs: `Auth check required { role: "user", is_producer: false, has_auth_header: true }` (when SOS cancelled). Earlier RTC: `Auth check required { role: undefined, is_producer: false, has_auth_header: true }`. |
| **Root cause** | Token request body may sometimes omit `role` or backend may not set it for admin requests, so `role` appears `undefined` in logs. When a later request (e.g. user) triggers "SOS cancelled," role is "user." |
| **Who fixes** | **Orchestrator** |
| **Action** | Ensure admin token requests always send `role: 'admin'` (admin panel already does). On the backend, always read and log `role` from the request body so token issuance and cancellation logic are consistent (e.g. do not issue tokens for cancelled SOS for any role, and log which role was requested). |

---

## 7. Invalid coordinates / filtered SOS events (dashboard map)

| Item | Detail |
|------|--------|
| **Symptom** | Admin console: `2 SOS event(s) filtered out due to invalid coordinates (0, 0). IDs: 8fa8d64b-..., a49715bd-...` |
| **Root cause** | Some SOS events in the database or feed have lat/lng 0 or missing coordinates. Dashboard correctly filters them so the map does not show invalid points. |
| **Who fixes** | **Orchestrator / Backend** (data), **User App** (capture) |
| **Action** | Validate or backfill SOS events so they have valid coordinates when available; ensure user app sends location when creating/updating SOS so (0,0) is not stored unless intended. |

---

## Summary table

| # | Issue | Owner |
|---|--------|--------|
| 1 | No video — "Waiting for live stream..." | **User App** (must publish to ZEGO room as Host) |
| 2 | SOS cancelled vs admin still CONNECTED | **Orchestrator** (consistency); **Admin** (optional: poll status, show "no longer active") |
| 3 | WebSocket closed before connection established | **Admin Panel** (Strict Mode / cleanup and single-join logic) |
| 4 | Permissions policy violation: unload | **Admin** (doc/workaround); **ZEGOCLOUD** (SDK change) |
| 5 | No LIVE responders / old location | **Responder App / Responders**; **Orchestrator** (optional config) |
| 6 | Auth role undefined in logs | **Orchestrator** (always set/read role for token requests) |
| 7 | Invalid coordinates (0,0) on map | **Orchestrator / User App** (data and capture) |

---

## Admin panel specific checklist

- [x] Viewer-only: no camera/mic publish (correct).
- [x] Token from Orchestrator with `role: 'admin'` (correct).
- [x] Same room ID format `sos_<SOS_ID>` (correct).
- [ ] Optional: Poll SOS status and show "SOS no longer active" when cancelled/ended.
- [ ] Optional: Reduce or document WebSocket warning in dev (Strict Mode / cleanup).
- [ ] Document "unload" violation as known ZEGO uikit behavior.
