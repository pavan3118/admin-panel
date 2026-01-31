# Phantom Leave & Admin Panel MediaSoup Architecture — Fix Summary

## Objective

Eliminate phantom leave: admin must never leave a room implicitly. Leave is sent only on explicit user intent (Exit, logout, intentional navigation). Live streams remain stable across UI rerenders, SOS switches, and state updates.

---

## What Was Fixed (Admin Side)

### FIX 1 — Leave is explicit, never automatic

**File:** `apps/admin-panel/src/lib/services/mediasoupAdminClient.ts`

- **Change:** `disconnect()` now accepts optional options: `disconnect(options?: { sendLeave?: boolean })`.
- **Behavior:**
  - `disconnect()` or `disconnect({ sendLeave: false })` → closes socket only. **No leave sent.**
  - `disconnect({ sendLeave: true })` → sends `leave` to signaling server, then closes socket.
- **Safety:** When `sendLeave: true`, a stack trace is logged so explicit leaves are traceable and phantom leaves are not.

### FIX 2 — Restrict leave usage: cleanupSOS vs exitSOS

**File:** `apps/admin-panel/src/lib/services/mediasoupAdminHandler.ts`

- **New:** `cleanupSOS(sosId?)` — tears down connection **without** sending leave or calling orchestrator. Use for:
  - Reconnect (clear failed connection before re-join)
  - SOS switch (leave existing before joining another)
  - Component unmount / effect cleanup
  - Any lifecycle cleanup where the user did not explicitly “exit”
- **New:** `exitSOS(sosId?)` — **explicit leave**: calls `client.disconnect({ sendLeave: true })`, notifies orchestrator, clears state. Use only for:
  - User clicks “Exit stream”
  - User navigates away intentionally (e.g. leaves live view)
  - Admin logs out / handler destroy
- **Updated:** `leaveSOS(sosId?)` remains the public API and delegates to `exitSOS(sosId?)`. Call only for explicit user exit.
- **Internal call sites updated:**
  - `_joinSOSInternal`: “reconnect” and “leave existing” now call `cleanupSOS()`, not `leaveSOS()`, so no leave is sent on reconnect or SOS switch.

### FIX 3 — Single room ownership (architecture)

- **Consumer service** (e.g. `LiveStreamConsumer` path): media only; its `disconnect()` does not send any leave (it only closes the consumer WebSocket).
- **Admin client** (mediasoupAdminHandler + MediaSoupAdminClient): control path; leave is sent only via `disconnect({ sendLeave: true })`, which is only used by `exitSOS()` / `leaveSOS()` for explicit exit.
- No automatic join/leave from UI lifecycle; stable identity per session.

### FIX 4 — React lifecycle hardening

**File:** `apps/admin-panel/src/components/admin/LiveStreamConsumer.tsx`

- **Clarified:** This component uses **MediasoupConsumerService** (consumer path). Its teardown only closes the consumer socket; it does **not** send a signaling `leave`. Phantom leave is not possible on this path.
- Unmount cleanup still does not send leave; it only closes local tracks and DOM bindings. No implicit signaling side effects.

### FIX 5 — Safety guards

- **mediasoupAdminClient:** When `disconnect({ sendLeave: true })` is called, `console.warn` logs the stack trace so every explicit leave is auditable.
- **mediasoupAdminHandler:** Before creating a new `MediaSoupAdminClient` for a given `sosId`, we ensure no duplicate client: if a client already exists, we call `cleanupSOS(sosId)` first, then create the new client.

---

## Removed Phantom Leave Paths

| Previous behavior | Change |
|-------------------|--------|
| `client.disconnect()` always sent `leave` | `disconnect()` sends nothing by default; only `disconnect({ sendLeave: true })` sends leave. |
| Reconnect called `leaveSOS(sosId)` → sent leave | Reconnect now uses `cleanupSOS(sosId)` → no leave. |
| “Leave existing” (SOS switch) called `leaveSOS(id)` → sent leave | Now uses `cleanupSOS(id)` → no leave. |
| Unmount / cleanup could trigger handler teardown that called `leaveSOS` | Handler teardown for lifecycle uses `cleanupSOS` where appropriate; only explicit exit uses `exitSOS` / `leaveSOS`. |

---

## Confirmation: No Automatic Leave

- **Default path:** All lifecycle-driven teardown (reconnect, SOS switch, unmount, cleanup) uses either:
  - Consumer service `disconnect()` (no leave), or
  - Admin client `disconnect({ sendLeave: false })` or handler `cleanupSOS()` (no leave).
- **Explicit leave:** The only place that sends `leave` is `mediasoupAdminClient.disconnect({ sendLeave: true })`, which is only called from `mediasoupAdminHandler.exitSOS()` / `leaveSOS()`, intended only for user-initiated exit, logout, or handler destroy.

---

## Optional: Admin Socket Lifecycle (High Level)

```
User selects SOS
  → joinSOS(sosId) / _joinSOSInternal
  → orchestratorAPI.joinSOS
  → new MediaSoupAdminClient, connect(), joinRoom
  → (no leave sent)

Lifecycle events (reconnect, SOS switch, unmount, cleanup):
  → cleanupSOS(sosId) or client.disconnect({ sendLeave: false })
  → socket closed, no leave, no orchestrator leave

User clicks "Exit" / logout / destroy handler:
  → exitSOS(sosId) or leaveSOS(sosId)
  → client.disconnect({ sendLeave: true })
  → leave sent to signaling, orchestratorAPI.leaveSOS, socket closed
```

---

## Validation Checklist (intended to pass after fixes)

- Admin can join a live stream.
- Admin stays connected; no leave unless user clicks “Exit” (or equivalent).
- No room closes unexpectedly due to phantom leave.
- WebRTC ICE/DTLS can reach stable state without being torn down by implicit leave.
- Switching SOS does not send leave for the previous room (cleanup only).
- Logs show no phantom leaves; explicit leaves are logged with stack trace when `sendLeave: true`.

---

## UI Note

If the admin UI has an “Exit stream” or “Stop watching” button that should leave the room on the **admin client** path (mediasoupAdminHandler), that button should call:

- `getMediaSoupAdminHandler(adminId).leaveSOS(sosId)`  
  or  
- `getMediaSoupAdminHandler(adminId).exitSOS(sosId)`  

so that leave is sent only on that explicit user action.
