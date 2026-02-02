# Admin Panel RTC Safety Audit

**Goal:** Ensure Admin does NOT interfere with user ZEGO RTC rooms.

**Audit date:** Based on current codebase (ZEGO UI Kit viewer-only path; legacy MediaSoup disabled).

---

## 1. ROOM PARTICIPATION CHECK

**Requirement:** Admin must NEVER call `loginRoom`, `createEngine`, `publishStream`. Admin must be VIEW-ONLY.

| Check | Result | Details |
|-------|--------|--------|
| `loginRoom` (ZEGO SDK) | **PASS** | Not used. Admin uses Zego UIKit only. |
| `createEngine` (ZEGO SDK) | **PASS** | Not used. |
| `publishStream` (ZEGO SDK) | **PASS** | Not used. |
| Publish / Host role | **PASS** | Only `ZegoUIKitPrebuilt.Audience`; `turnOnCameraWhenJoining: false`, `turnOnMicrophoneWhenJoining: false`; all publish/device toggles disabled. |

**Active path:** `LiveSosView` → `joinRoomAsViewer()` → `ZegoUIKitPrebuilt.create(kitToken)` then `zp.joinRoom({ scenario: { config: { role: ZegoUIKitPrebuilt.Audience } }, ... })`. No producer/Host usage.

---

## 2. ROLE & TOKEN CHECK

**Requirement:** Verify admin does NOT reuse user tokens; token usage must be isolated.

| Check | Result | Details |
|-------|--------|--------|
| Admin requests `rtc/zego/token` | **Used** | Admin **does** call `rtc/zego/token` to obtain its **own** viewer token (required to join as audience). |
| Same endpoint, different identity | **PASS** | Request body: `{ userId: adminUserId, role: 'admin', sosId }`. `userId` = logged-in admin (auth) or fixed fallback `admin-panel-viewer`. |
| Reuse of user tokens | **PASS** | Admin never uses a token issued for a user. Token is always requested with `role: 'admin'` and admin’s own `userId`. |

**Exact flow:**  
`getZegoKitToken()` → `orchestratorAPI.getZegoToken(sosId, userID)` → `makeRequest('rtc/zego/token', { userId, role: 'admin', sosId })`.  
`userID` comes from `checkAuth()?.userId` or `FALLBACK_ADMIN_VIEWER_ID`; never the victim/user id.

---

## 3. ROOM LIFECYCLE CHECK

**Requirement:** Admin must NOT trigger `sos_cancelled`, close the room, or destroy the RTC session.

| Check | Result | Details |
|-------|--------|--------|
| Trigger `sos_cancelled` | **PASS** | No code path sets SOS status to `sos_cancelled` for ZEGO. |
| Close ZEGO room | **PASS** | Admin only calls `zp.hangUp()` (leave own connection). Does not close room or end session for others. |
| Destroy RTC session indirectly | **PASS** | No ZEGO API calls that would tear down the room or other participants’ sessions. |
| Dashboard “Resolve” | **Note** | `handleResolveEvent` updates `sos_alerts` (e.g. status `resolved`, `resolved_at`). This is CRM/alert lifecycle, not ZEGO room lifecycle. |

**Orchestrator:** `joinSOS` / `leaveSOS` exist in `orchestratorAPI` but are **not** used by the ZEGO live-view path. They are only referenced by the legacy MediaSoup handler (disabled). The active viewer path does not call `joinSOS` or `leaveSOS`.

---

## 4. BACKEND INTERACTION (ISOLATION)

**Requirement:** Admin actions must not share user identity; logically isolated.

| Check | Result | Details |
|-------|--------|--------|
| `roomId` | **Same by design** | Admin joins same room `sos_<SOS_ID>` as the user to view the stream. Required for viewer-only. |
| `userId` | **PASS** | Admin uses its own identity: Supabase auth `session.user.id` or `admin-panel-viewer`. Never the victim/user `user_id`. |
| Token request identity | **PASS** | Every token request uses admin `userId` and `role: 'admin'`. |

Conclusion: Same room (viewer requirement), different participant identity — no overlap with user/victim.

---

## 5. EXACT FUNCTION NAMES (ZEGO path)

| Function / API | File | Purpose |
|----------------|------|--------|
| `joinRoomAsViewer()` | `zegoAdminRTC.ts` | Only entry for admin ZEGO join; viewer only. |
| `getZegoKitToken()` | `zegoAdminRTC.ts` | Resolves token (orchestrator or fallback); uses admin `userId`. |
| `orchestratorAPI.getZegoToken()` | `orchestratorAPI.ts` | POST `rtc/zego/token` with `userId`, `role: 'admin'`, `sosId`. |
| `zp.joinRoom()` | `zegoAdminRTC.ts` | Zego UIKit join with `role: ZegoUIKitPrebuilt.Audience` only. |
| `zp.hangUp()` | `zegoAdminRTC.ts` | Admin leaves own connection only. |

Not used on ZEGO path: `loginRoom`, `createEngine`, `publishStream`, `joinSOS`, `leaveSOS` (for the live stream UI).

---

## 6. FINAL VERDICT

| Criterion | Result |
|-----------|--------|
| 1. Room participation (no loginRoom / createEngine / publishStream; view-only) | **PASS** |
| 2. Role & token (no reuse of user tokens; admin-only identity) | **PASS** |
| 3. Room lifecycle (no sos_cancelled; no close/destroy RTC session) | **PASS** |
| 4. Backend interaction (same roomId for viewing; different userId) | **PASS** |

**Conclusion:** **Admin panel is RTC-safe.**  

The admin panel uses only the ZEGO UI Kit in Audience mode, requests its own token with `role: 'admin'` and admin `userId`, and does not call ZEGO or backend APIs that would close the room, cancel the SOS for RTC, or reuse the user’s identity. Legacy MediaSoup join/leave is disabled and not used by the current live-view flow.
