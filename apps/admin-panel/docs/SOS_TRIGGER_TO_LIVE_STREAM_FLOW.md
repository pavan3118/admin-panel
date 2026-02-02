# How It Works: SOS Trigger → Admin Alert → Live Stream

This document explains the **end-to-end flow** from when a user triggers an SOS to when an admin views the live stream in the admin panel.

---

## Overview (3 steps)

1. **User triggers SOS** (in user app / mobile app).
2. **Admin panel gets the SOS alert** (Real-time SOS dashboard).
3. **Admin clicks "View Stream"** → Admin joins ZEGOCLOUD room `sos_<SOS_ID>` as **viewer** and sees/hears the live stream **if the user app is already publishing** in that same room.

---

## Step-by-step flow

### Step 1: User triggers SOS (user app)

- The **user** (person in distress) triggers an SOS from the **user app** (e.g. mobile app or web).
- The user app typically:
  - Creates an SOS alert (e.g. in Supabase `sos_alerts` or via your backend).
  - **For live stream to work:** The user app must also **join ZEGOCLOUD room `sos_<SOS_ID>` as HOST** and **publish camera + microphone**.
- **Room ID rule:** Same as admin panel: **`sos_<SOS_ID>`** where `<SOS_ID>` is the SOS/alert ID (e.g. UUID or numeric ID from your system).

So when the user triggers SOS, the **user app** should:

1. Create the SOS alert (your existing logic).
2. Join ZEGOCLOUD room **`sos_<that_sos_id>`** as **Host**.
3. Turn on camera and microphone and start publishing.

If the user app does **not** join ZEGOCLOUD and publish, the admin will still be able to **join** the room, but will only see “Waiting for live stream...” until someone publishes.

---

### Step 2: Admin panel gets the SOS alert

- SOS alerts are shown in the admin panel in two places:
  - **Real-time SOS** tab: list of active SOS events (from your backend/Supabase/orchestrator).
  - **Live Stream** tab: stream list (built from `sos_alerts` + active sessions; you can also open a stream from Real-time SOS via “View Stream”).
- Alerts usually come from:
  - Supabase `sos_alerts` (or similar table), and/or
  - Your orchestrator / backend that creates the SOS record.
- When a new SOS is created, the admin sees it in the **Real-time SOS** dashboard (and optionally in the Live Stream stream list after refresh).

---

### Step 3: Admin views the live stream

**Option A — From Real-time SOS tab**

1. Admin is on **Real-time SOS** tab and sees the new SOS event (user name, location, time, etc.).
2. Admin clicks **“View Stream”** on that event.
3. The dashboard:
   - Calls `handleViewStream(event)`.
   - Sets `selectedEventForStream(event)` and switches to the **Live Stream** tab (`setActiveTab('zego-player')`).
4. **ZegoPlayerDashboard** receives `selectedEvent` and:
   - Auto-selects the stream for that SOS (or creates a “synthetic” stream with `sosId = event.id`).
   - Renders **LiveSosView** with `sosId={event.id}` (or the correct SOS ID).
5. **LiveSosView**:
   - Calls `joinRoomAsViewer(sosId)` from `zegoAdminRTC.ts`.
   - Resolves room ID as **`sos_<sosId>`** (e.g. `sos_abc-123-uuid`).
   - Joins that ZEGOCLOUD room as **Audience** (viewer only: no camera, no mic).
6. **Result:**
   - If the **user app** is already in room `sos_<sosId>` and publishing → admin **sees and hears** the live stream.
   - If no one is publishing yet → admin sees “Waiting for live stream...” until the user app (or another host) starts publishing.

**Option B — From Live Stream tab**

1. Admin opens the **Live Stream** tab.
2. The stream list shows active SOS streams (from Supabase + orchestrator).
3. Admin **clicks a stream** in the list.
4. **LiveSosView** is shown for that stream’s SOS ID and joins room **`sos_<SOS_ID>`** as viewer.
5. Same result as Option A: live video/audio if the user app (or host) is publishing in that room.

---

## Critical requirement: same room ID

For the admin to see the live stream:

| Who              | ZEGOCLOUD room    | Role     | Action                    |
|------------------|-------------------|----------|----------------------------|
| **User app**     | `sos_<SOS_ID>`    | **Host** | Join and publish camera/mic |
| **Admin panel**  | `sos_<SOS_ID>`    | **Audience** | Join and view only       |

- **SOS_ID** must be the **same** in both apps (e.g. the SOS alert ID from your database when the user triggered the SOS).
- Admin panel already uses **`sos_<SOS_ID>`** (see `getZegoRoomId(sosId)` in `zegoAdminRTC.ts`).
- So the **user app** must use the **same** room ID format: **`sos_<SOS_ID>`** when it joins as Host after the user triggers SOS.

---

## Summary diagram

```
[User triggers SOS in user app]
         │
         ▼
[User app creates SOS alert]  ──────────►  [Admin sees alert in Real-time SOS tab]
         │
         ▼
[User app joins ZEGOCLOUD room sos_<SOS_ID> as Host, publishes camera/mic]
         │
         │  (same room)
         │
[Admin clicks "View Stream" on that SOS]
         │
         ▼
[Dashboard switches to Live Stream tab, passes selectedEvent]
         │
         ▼
[ZegoPlayerDashboard shows LiveSosView for that SOS ID]
         │
         ▼
[LiveSosView joins ZEGOCLOUD room sos_<SOS_ID> as Audience]
         │
         ▼
[Admin sees and hears the live stream from the user app]
```

---

## Checklist for live stream to work

- [ ] **User app:** When user triggers SOS, user app joins ZEGOCLOUD room **`sos_<SOS_ID>`** (same ID as the SOS alert).
- [ ] **User app:** User app joins as **Host** and publishes **camera** and **microphone**.
- [ ] **Admin panel:** ZEGOCLOUD credentials set in `.env` (`VITE_ZEGO_APP_ID`, `VITE_ZEGO_SERVER_SECRET`) or via backend token.
- [ ] **Same project:** User app and admin panel use the **same ZEGOCLOUD project** (same App ID / token server).

Once the user app publishes to `sos_<SOS_ID>` and the admin clicks “View Stream” for that SOS, the admin will see the live stream in the Live Stream tab.
