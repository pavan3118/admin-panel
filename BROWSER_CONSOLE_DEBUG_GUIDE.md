# Browser Console Debugging Guide

## What to Check in Your Browser Console

Now that the fix has been applied, please open your browser's Developer Console (F12) and look for these specific log patterns:

### ✅ EXPECTED SUCCESS FLOW (After Fix):

```
✅ Recv transport created, id: [transport-id]
✅ Transport ready = true
📦 Queued producer audio: [producer-id]
📦 Queued producer video: [producer-id]
📦 Processing 2 queued producer(s)
🎬 Consuming audio: [producer-id]
🔍 Transport state before consume: new
📥 Server returned consume data for audio: {...}
🔌 recvTransport.on("connect") fired - DTLS handshake starting...
📤 Sending dtlsParameters to server: {...}
✅ connectTransport response received - DTLS handshake complete
✅ Consumer created for audio, track.readyState: live
▶️ Consumer resumed for audio
🎬 Consuming video: [producer-id]
📥 Server returned consume data for video: {...}
✅ Consumer created for video, track.readyState: live
▶️ Consumer resumed for video
```

### ❌ ERROR PATTERNS TO LOOK FOR:

#### 1. **DTLS Error (Old Issue - Should Be Fixed Now)**
```
❌ Error consuming video media: Error: no a=setup found at SDP session or media level
```
**If you still see this:** The fix didn't work, transport handlers not registered properly.

#### 2. **Transport Not Ready**
```
❌ Transport handlers not ready, cannot consume yet
```
**Meaning:** `transportReady` flag is false, event handlers not set up.

#### 3. **Duplicate Consume Attempts**
```
⏭️ Skipping duplicate consume for audio: [producer-id]
⏭️ Skipping duplicate consume for video: [producer-id]
```
**Meaning:** Race condition detected and prevented (this is GOOD).

#### 4. **Queue Processing Issues**
```
⏳ Already processing queue, skipping...
```
**Meaning:** Concurrent queue processing prevented (this is GOOD).

#### 5. **No Streams Available**
```
ℹ️ No queued producers to process
```
**Meaning:** No producers were queued, check if mobile app is streaming.

## Step-by-Step Browser Console Check

### Step 1: Clear Console
1. Open Developer Tools (F12)
2. Go to Console tab
3. Click "Clear console" button
4. Keep console open

### Step 2: Select a Stream
1. In the dashboard, click on a live stream in the list
2. Watch the console logs appear in real-time

### Step 3: Look for Key Indicators

#### Check 1: Transport Creation
Look for:
```
✅ Recv transport created, id: [id]
✅ Transport ready = true
```

#### Check 2: Producer Queue
Look for:
```
📦 Queued producer audio: [id]
📦 Queued producer video: [id]
📦 Processing 2 queued producer(s)
```

#### Check 3: DTLS Handshake
Look for:
```
🔌 recvTransport.on("connect") fired - DTLS handshake starting...
✅ connectTransport response received - DTLS handshake complete
```

#### Check 4: Consumer Creation
Look for:
```
✅ Consumer created for audio, track.readyState: live
✅ Consumer created for video, track.readyState: live
```

#### Check 5: Video Element
Look for:
```
🎬 Attaching VIDEO track
🎬 Track readyState: live
▶️ Video playing successfully
```

## Common Issues and Solutions

### Issue 1: "Transport state: new" Forever
**Symptom:** Transport never connects, stays in "new" state
**Solution:** Check if orchestrator server is running on `ws://34.100.155.72:3000`

### Issue 2: "No queued producers to process"
**Symptom:** No producers available to consume
**Solution:** 
- Check if mobile app is streaming
- Check if `sos_sessions` table has active sessions
- Verify `room_id` matches between mobile and admin

### Issue 3: Video Element Not Playing
**Symptom:** Consumer created but video doesn't play
**Solution:** Check for browser autoplay policy errors:
```
DOMException: play() failed because the user didn't interact with the document first
```
Click anywhere on the page to enable autoplay.

### Issue 4: WebSocket Connection Failed
**Symptom:** 
```
❌ WS disconnected
```
**Solution:** Check orchestrator server is accessible at `ws://34.100.155.72:3000`

## What to Report Back

Please copy and paste the following from your browser console:

1. **All logs starting with these emojis:**
   - ✅ (success)
   - ❌ (error)
   - 🔌 (connection)
   - 📦 (queue)
   - 🎬 (consuming)
   - ▶️ (playing)

2. **Any errors or warnings (red/yellow text)**

3. **The final state:**
   - Is video playing? (Yes/No)
   - What is the last log message?
   - What is the transport connection state?

## Quick Test Commands

Open browser console and run these commands:

### Check Video Element
```javascript
const video = document.querySelector('video');
console.log('Video element:', {
  exists: !!video,
  srcObject: video?.srcObject,
  readyState: video?.readyState,
  paused: video?.paused,
  muted: video?.muted
});
```

### Check MediaStream
```javascript
const video = document.querySelector('video');
const stream = video?.srcObject;
console.log('MediaStream:', {
  exists: !!stream,
  active: stream?.active,
  videoTracks: stream?.getVideoTracks().length,
  audioTracks: stream?.getAudioTracks().length,
  videoTrackState: stream?.getVideoTracks()[0]?.readyState,
  audioTrackState: stream?.getAudioTracks()[0]?.readyState
});
```

### Force Video Play
```javascript
const video = document.querySelector('video');
video?.play().then(() => {
  console.log('✅ Video playing');
}).catch(err => {
  console.error('❌ Play failed:', err);
});
```

## Expected Timeline

After selecting a stream, you should see logs appear within:
- **0-500ms:** Transport creation, queue setup
- **500-2000ms:** DTLS handshake, consumer creation
- **2000-3000ms:** Video track attachment, playback start
- **3000ms+:** Streaming active

If any step takes longer than these times, there's an issue.
