# Video Not Decoding - Fresh MediaStream Fix

## Issue Identified

From your manual check:
```javascript
Video check: {
  readyState: 0,        // ❌ HAVE_NOTHING - no data loaded
  paused: true,
  videoWidth: 0,        // ❌ No dimensions - not decoding
  videoHeight: 0,       // ❌ No dimensions - not decoding
  currentTime: 0
}
```

**Problem:** The video track is attached (`readyState: 'live'`) but the video element is **not decoding frames**.

## Root Cause

Some browsers (especially Chrome/Edge) have issues when:
1. Tracks are added/removed from an existing MediaStream
2. The same MediaStream object is reused across multiple track changes
3. The video element doesn't properly initialize the decoder for WebRTC tracks

## Fix Applied

### Change 1: Fresh MediaStream for Video Track

**File:** `LiveStreamConsumer.tsx` (attachVideoTrack function)

**Before:**
```typescript
// Reused the same MediaStream, adding/removing tracks
const stream = mediaStreamRef.current;
stream.getVideoTracks().forEach(t => stream.removeTrack(t));
stream.addTrack(track);
video.srcObject = stream;
```

**After:**
```typescript
// Create a FRESH MediaStream with ONLY the video track
const freshStream = new MediaStream([track]);

console.log('🎬 Creating fresh MediaStream for video track:', {
  trackId: track.id,
  trackReadyState: track.readyState,
  trackEnabled: track.enabled,
  streamId: freshStream.id,
  streamActive: freshStream.active
});

// Clear and reset video element
video.srcObject = null;
video.load();

// Small delay to ensure clean state
await new Promise(resolve => setTimeout(resolve, 100));

// Set the FRESH stream
video.srcObject = freshStream;
video.load();
```

**Why this works:**
- Fresh MediaStream ensures clean decoder initialization
- Browser treats it as a new stream, not a modified one
- Avoids issues with track add/remove on existing streams
- 100ms delay ensures video element fully resets

### Change 2: Track Event Monitoring

Added event listeners to diagnose track issues:

```typescript
track.onended = () => {
  console.error('❌ Video track ended unexpectedly!');
};

track.onmute = () => {
  console.warn('⚠️ Video track muted!');
};

track.onunmute = () => {
  console.log('✅ Video track unmuted');
};
```

### Change 3: Enhanced Logging

Added detailed logging to track video state:

```typescript
console.log('🎬 Video element configured:', {
  streamActive: freshStream.active,
  streamId: freshStream.id,
  trackId: track.id,
  trackEnabled: track.enabled,
  trackMuted: track.muted,
  trackReadyState: track.readyState,
  videoWidth: video.videoWidth,
  videoHeight: video.videoHeight
});
```

## What to Do Now

### Step 1: Refresh Browser

**IMPORTANT:** You must refresh to get the new code.

1. **Hard refresh** (Ctrl+Shift+R or Cmd+Shift+R)
2. **Clear console** (F12 → Console → Clear)
3. **Select the stream** again

### Step 2: Look for New Logs

You should now see:

```
🎬 Creating fresh MediaStream for video track: {
  trackId: "...",
  trackReadyState: "live",
  trackEnabled: true,
  streamId: "...",
  streamActive: true
}

🎬 Video element configured: {
  streamActive: true,
  trackEnabled: true,
  trackMuted: false,
  trackReadyState: "live"
}

🎬 Play attempt #1, videoWidth: 0, videoHeight: 0
🎬 Play attempt #2, videoWidth: 1280, videoHeight: 720  ← Should see dimensions!
✅ ✅ ✅ VIDEO IS NOW PLAYING! ✅ ✅ ✅
```

### Step 3: Manual Diagnostic (if still not working)

If video still doesn't show after refresh, run this in browser console:

```javascript
const video = document.querySelector('video');
const stream = video.srcObject;
const videoTrack = stream?.getVideoTracks()[0];

console.log('🔍 Detailed Video Diagnostic:', {
  // Video Element
  videoElement: {
    readyState: video.readyState,
    paused: video.paused,
    muted: video.muted,
    autoplay: video.autoplay,
    playsInline: video.playsInline,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    currentTime: video.currentTime
  },
  
  // MediaStream
  stream: {
    id: stream?.id,
    active: stream?.active,
    videoTrackCount: stream?.getVideoTracks().length,
    audioTrackCount: stream?.getAudioTracks().length
  },
  
  // Video Track
  videoTrack: {
    id: videoTrack?.id,
    kind: videoTrack?.kind,
    label: videoTrack?.label,
    readyState: videoTrack?.readyState,
    enabled: videoTrack?.enabled,
    muted: videoTrack?.muted,
    settings: videoTrack?.getSettings()
  }
});

// Try to get track capabilities (codec info)
try {
  const capabilities = videoTrack?.getCapabilities();
  console.log('🎥 Video Track Capabilities:', capabilities);
} catch (e) {
  console.warn('⚠️ Could not get track capabilities:', e);
}

// Force play
video.play()
  .then(() => console.log('✅ Video playing'))
  .catch(e => console.error('❌ Play failed:', e));
```

### Step 4: Check Mobile App Video Settings

If the track is live but not producing frames, check mobile app:

1. **Camera permission granted?**
2. **Camera actually recording?** (should see preview)
3. **Video codec supported?** (H.264 is standard)

## Possible Issues and Solutions

### Issue 1: Track is Muted

If you see:
```
⚠️ Video track muted!
```

**Solution:** The mobile app's camera is muted or not sending frames.
- Check mobile app camera preview
- Restart the mobile app
- Check camera permissions

### Issue 2: Track Ended

If you see:
```
❌ Video track ended unexpectedly!
```

**Solution:** The mobile app stopped the video track.
- Mobile app crashed or was closed
- Network connection lost
- Restart mobile app

### Issue 3: Codec Not Supported

If track is live but `videoWidth` stays 0:

**Solution:** Browser can't decode the video codec.
- Check browser console for codec errors
- Try different browser (Chrome/Edge recommended)
- Check mobile app is sending H.264 (most compatible)

### Issue 4: Hardware Acceleration

Some browsers need hardware acceleration enabled:

1. Chrome: `chrome://settings/system`
2. Enable "Use hardware acceleration when available"
3. Restart browser

## Expected Timeline

After refresh and selecting stream:

- **0-500ms:** Fresh MediaStream created, track attached
- **500-1000ms:** Video element loads, decoder initializes
- **1000-2000ms:** First frames decoded, dimensions appear
- **2000ms+:** Video playing smoothly

If it takes longer than 3 seconds, there's likely a codec or track issue.

## Success Indicators

✅ **Video Working:**
```
streamActive: true
trackReadyState: "live"
trackEnabled: true
trackMuted: false
videoWidth: 1280 (or other non-zero value)
videoHeight: 720 (or other non-zero value)
readyState: 4 (HAVE_ENOUGH_DATA)
```

❌ **Video Not Working:**
```
videoWidth: 0
videoHeight: 0
readyState: 0 (HAVE_NOTHING)
```

## Next Steps

1. **Refresh browser** (Ctrl+Shift+R)
2. **Select stream** again
3. **Watch console** for new logs
4. **Check video dimensions** appear within 2-3 seconds
5. **Report back** with:
   - New console logs
   - Video dimensions (if any)
   - Whether video is visible

The fresh MediaStream approach should resolve the decoding issue!
