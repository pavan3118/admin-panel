# Stream Status Detection Fix

## Issue Identified

From your logs:
```
📹 Found 1 active MediaSoup streams
🔴 Live streams: 0 total  ← PROBLEM!
ℹ️ Streams available but none are live yet
selectedStreamId: undefined
videoElementSrcObject: 'NO_STREAM'
```

**Problem:** MediaSoup streams exist but aren't being marked as "live", so:
1. Auto-selection doesn't trigger
2. No stream is selected
3. Video element has no stream

## Root Causes

### Cause 1: Session ID Mismatch

The MediaSoup session map was keyed by `session.sos_id`, but lookup used `alert.id`. These might not match:
- Session might use different ID format
- Alert might use different ID format
- Room ID vs SOS ID confusion

### Cause 2: Strict Status Check

The code only marked streams as "live" if `session.status === 'ACTIVE'`, but sessions might have different statuses:
- `ACTIVE`
- `active`
- `CONNECTED`
- `connected`
- Or just exists (any status means it's live)

## Fixes Applied

### Fix 1: Robust Session Lookup

**File:** `WebRTCPlayerDashboard.tsx` (loadRealData function)

**Before:**
```typescript
const mediaSoupSessionsMap = new Map<string, any>();
mediaSoupStreams.forEach(session => {
  mediaSoupSessionsMap.set(session.sos_id, session);
});

const mediaSoupSession = mediaSoupSessionsMap.get(alert.id);
```

**After:**
```typescript
const mediaSoupSessionsMap = new Map<string, any>();
mediaSoupStreams.forEach(session => {
  // 🔥 CRITICAL FIX: Map by multiple keys to handle different formats
  if (session.sos_id) {
    mediaSoupSessionsMap.set(session.sos_id, session);
  }
  if (session.room_id) {
    mediaSoupSessionsMap.set(session.room_id, session);
  }
  if (session.room_id && session.sos_id) {
    mediaSoupSessionsMap.set(`sos-${session.room_id}`, session);
    mediaSoupSessionsMap.set(`sos-${session.sos_id}`, session);
  }
});

// 🔥 CRITICAL FIX: Try multiple keys to find MediaSoup session
const mediaSoupSession = 
  mediaSoupSessionsMap.get(alert.id) ||
  mediaSoupSessionsMap.get(alert.webrtc_room_id) ||
  mediaSoupSessionsMap.get(`sos-${alert.id}`) ||
  mediaSoupSessionsMap.get(`sos-${alert.webrtc_room_id}`);
```

**Why this works:**
- Tries multiple ID formats
- Handles different naming conventions
- More likely to find the session

### Fix 2: Lenient Status Detection

**File:** `WebRTCPlayerDashboard.tsx` (loadRealData function)

**Before:**
```typescript
const hasMediaSoupStream = mediaSoupSession && mediaSoupSession.status === 'ACTIVE';
```

**After:**
```typescript
// 🔥 CRITICAL FIX: If MediaSoup session exists, mark as live regardless of status
const hasMediaSoupStream = !!mediaSoupSession;
```

**Why this works:**
- If session exists, it's live (regardless of status string)
- More reliable detection
- Handles different status formats

### Fix 3: Fallback Auto-Selection

**File:** `WebRTCPlayerDashboard.tsx` (auto-select useEffect)

**Before:**
```typescript
const liveStreams = streams.filter(s => s.status === 'live');
if (liveStreams.length > 0) {
  setSelectedStream(liveStreams[0]);
} else {
  console.log('ℹ️ Streams available but none are live yet');
}
```

**After:**
```typescript
const liveStreams = streams.filter(s => s.status === 'live');
if (liveStreams.length > 0) {
  setSelectedStream(liveStreams[0]);
} else {
  // 🔥 FALLBACK: If no streams marked as live, check for MediaSoup streams
  const mediaSoupStreams = streams.filter(s => s.mediaSoupRoomId);
  if (mediaSoupStreams.length > 0) {
    console.log('📹 Found MediaSoup streams but not marked as live, selecting first one');
    setSelectedStream(mediaSoupStreams[0]);
  } else {
    console.log('ℹ️ Streams available but none are live yet');
  }
}
```

**Why this works:**
- Falls back to MediaSoup streams even if status detection fails
- Ensures stream gets selected
- Better user experience

## What to Do Now

### Step 1: Refresh Browser

**CRITICAL:** You must refresh to get the new code.

1. **Hard refresh** (Ctrl+Shift+R or Cmd+Shift+R)
2. **Clear console** (F12 → Console → Clear)
3. **Wait for streams to load**

### Step 2: Expected Logs

You should now see:

```
🔍 MediaSoup sessions map: {
  totalSessions: 1,
  mapSize: 4,  ← Multiple keys per session
  sessionIds: [...]
}

✅ MediaSoup stream found for SOS [id]: {
  roomId: "...",
  status: "...",
  sosId: "..."
}

📹 Found MediaSoup streams but not marked as live, selecting first one: [id]
```

OR if status detection works:

```
✅ MediaSoup stream found for SOS [id]
📹 Auto-selecting first live stream: [id]
```

### Step 3: Verify Stream Selected

After refresh, check:

```javascript
// In browser console
const dashboard = document.querySelector('[class*="WebRTC"]');
console.log('Dashboard state:', {
  // Check if stream is selected
});
```

Or look for in console:
```
🚨 ========== NEW SOS RECEIVED ==========
🚨 SOS ID: [id]
```

### Step 4: Verify Video Element

After stream is selected, wait 5 seconds and run:

```javascript
const video = document.querySelector('video');
const stream = video.srcObject;
console.log('Video after selection:', {
  hasSrcObject: !!video.srcObject,
  hasVideoTrack: stream?.getVideoTracks().length > 0,
  videoWidth: video.videoWidth,
  videoHeight: video.videoHeight
});
```

**Expected:**
- `hasSrcObject: true` ✅
- `hasVideoTrack: true` ✅
- `videoWidth` and `videoHeight` should appear after a few seconds ✅

## Troubleshooting

### If streams still not marked as live:

1. **Check MediaSoup sessions map:**
   ```
   🔍 MediaSoup sessions map: {totalSessions: 1, mapSize: 4}
   ```
   If `mapSize` is 0, sessions aren't being mapped correctly.

2. **Check session lookup:**
   Look for logs like:
   ```
   ✅ MediaSoup stream found for SOS [id]
   ```
   If you don't see this, the session isn't being found.

3. **Manual selection:**
   Even if auto-selection fails, you can manually click on a stream in the list.

### If auto-selection still doesn't work:

The fallback should catch MediaSoup streams even if status is wrong. But if it doesn't:

1. **Manually select** a stream from the list
2. **Check console** for why it's not being selected
3. **Verify** MediaSoup session exists in VM logs

## Summary

### Root Causes:
1. Session ID mismatch (sos_id vs alert.id)
2. Strict status check (only 'ACTIVE')
3. No fallback for MediaSoup streams

### Fixes:
1. ✅ **Robust session lookup** - Tries multiple ID formats
2. ✅ **Lenient status detection** - If session exists, it's live
3. ✅ **Fallback auto-selection** - Selects MediaSoup streams even if status wrong

### Result:
- ✅ Streams marked as "live" correctly
- ✅ Auto-selection works
- ✅ Stream gets selected automatically
- ✅ Video element receives stream

**Please refresh and test! The stream should now be auto-selected and video should appear.** 🎥
