# Admin Panel – ZEGO / Orchestrator Code Locations

**Locations only** (file path + line range). Use with [ADMIN_PANEL_ORCHESTRATOR_CHECKLIST.md](./ADMIN_PANEL_ORCHESTRATOR_CHECKLIST.md) to align full UUID for sosId, `sos_<uuid>` for room ID, and no `.slice(5)` / `.slice(12)` on prefixed keys.

---

## Summary

| # | File | What to find |
|---|------|--------------|
| 1 | `src/lib/services/zegoAdminRTC.ts` | getRawSosId, getZegoRoomId, getZegoStreamId, getZegoKitToken, doJoinRoomAsViewer |
| 2 | `src/lib/services/orchestratorAPI.ts` | getZegoToken, normalizeSosIdForToken, getActiveSOSStreams |
| 3 | `src/components/admin/ZegoPlayerDashboard.tsx` | Stream fetch + selection + LiveSosView props |
| 4 | `src/components/admin/LiveSosView.tsx` | Props + joinRoomAsViewer usage |

---

## 1. `src/lib/services/zegoAdminRTC.ts`

| Item | Lines | Description |
|------|-------|-------------|
| **getRawSosId(sosId)** | **99–105** | Full function. Strips prefix: `sos_stream_` → slice(11), `sos_` → slice(4), `sos-` → slice(4). No slice(5) or slice(12). |
| **getZegoRoomId(sosId)** | **111–114** | Returns `sos_${getRawSosId(sosId)}`. |
| **getZegoStreamId(sosId)** | **121–124** | Returns `sos_stream_${getRawSosId(sosId)}`. |
| **getZegoKitToken(params)** | **196–267** | Orchestrator call: when `useOrchestratorForToken && sosId`, calls `orchestratorAPI.getZegoToken(sosId, userID)` (line 213). Passes **sosId** and **roomID** in params; uses response **roomId** for Kit Token and returns it. |
| **doJoinRoomAsViewer(sosId, ...)** | **350–453** | Full function. Uses **sosId** (already raw UUID from caller). Calls `getZegoKitToken({ roomID: options.roomId \|\| fallbackRoomID, userID, userName, sosId })` (373–378). Room for join: `roomID = tokenResult.roomId ?? options.roomId ?? fallbackRoomID`; if `roomID.startsWith('sos-')` then `roomID = sos_${roomID.slice(4)}` (382–388). No slice(5). |

---

## 2. `src/lib/services/orchestratorAPI.ts`

| Item | Lines | Description |
|------|-------|-------------|
| **normalizeSosIdForToken(sosId)** | **461–467** | Private static. Same logic as getRawSosId: `sos_stream_` → slice(11), `sos_` → slice(4), `sos-` → slice(4). No slice(5). |
| **getZegoToken(sosId, userId)** | **476–505** | Normalizes with `normalizeSosIdForToken(sosId)` (478). Request body: `{ userId, role: 'admin', sosId: normalizedSosId }` (479–483). Returns `{ token, roomId: roomIdStr }` from response `room_id` / `roomId`. |
| **getActiveSOSStreams()** | **340–384** | Returns `SOSSession[]` from `sos_sessions` table. Columns: `sos_id`, `user_id`, `room_id`, `status`, `created_at`, `activated_at`, `last_heartbeat`. No mapping to camelCase; session has **sos_id** and **room_id** (snake_case). |

---

## 3. `src/components/admin/ZegoPlayerDashboard.tsx`

| Item | Lines | Description |
|------|-------|-------------|
| **Fetch active streams** | **151–356** | `loadRealData()`: calls `orchestratorAPI.getActiveSOSStreams()` (159); builds streams from sessions (181–210) and from alerts + activeSessionsMap (249–259, 267–328). |
| **Per-stream fields** | **181–210**, **302–327** | From sessions: `id: sos-${sosId}`, `mediaSoupRoomId: session.room_id`, `zegoStreamId: getZegoStreamId(sosId)` (sosId = session.sos_id \|\| getRawSosId(session.room_id)). From alerts: `id: sos-${alert.webrtc_room_id \|\| alert.id}`, `mediaSoupRoomId: hasActiveStream ? activeSession.room_id : undefined`, `zegoStreamId: getZegoStreamId(alert.webrtc_room_id \|\| alert.id)`. |
| **Selected stream** | **84**, **586–592** | State: `selectedStream`, `setSelectedStream`. `handleStreamClick`: reads `data-stream-id`, finds stream in streams/allStreams, `setSelectedStream(stream)`. |
| **LiveSosView props** | **723–734** | `<LiveSosView sosId={getRawSosId(selectedStream.zegoStreamId ?? selectedStream.id)} onClose={...} label={...} initialRoomId={selectedStream.mediaSoupRoomId ?? undefined} metadata={...} />`. |

---

## 4. `src/components/admin/LiveSosView.tsx`

| Item | Lines | Description |
|------|-------|-------------|
| **Props (names & types)** | **34–41**, **97** | `LiveSosViewProps`: `sosId: string`, `onClose?: () => void`, `label?: string`, `metadata?: LiveSosMetadata \| null`, `initialRoomId?: string \| null`. Component: `LiveSosView({ sosId, onClose, label, metadata, initialRoomId })`. |
| **Receives roomId** | **41**, **167–178** | As **initialRoomId**. If present, normalizes: `rawFromProp.startsWith('sos-') ? sos_${rawFromProp.slice(4)} : rawFromProp`. If not set, fetches `orchestratorAPI.getSOSStreamInfo(rawSosId)` and uses `session.room_id` (or roomId). |
| **joinRoomAsViewer usage** | **186–188** | `joinRoomAsViewer(rawSosId, { container, roomId: roomIdFromOrchestrator, userID: adminUserId, userName: 'Control Room', onJoin, onLeave, onStreamUpdate, onError })`. Passes **rawSosId** (getRawSosId(sosId)) and **roomId** from API or normalized initialRoomId. |
