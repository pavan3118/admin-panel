/**
 * ZEGO Live Stream debug helper — run from console: window.__ZEGO_DEBUG__()
 * Use after opening Live Stream and selecting an SOS to inspect room, stream, and video element state.
 */

export interface ZegoLiveStreamDebugState {
  roomId: string | null;
  streamId: string | null;
  videoElement: {
    found: boolean;
    id: string | null;
    hasSrcObject: boolean;
    videoWidth: number;
    videoHeight: number;
    readyState: number;
    readyStateLabel: string;
  };
  hint: string;
  timestamp: string;
}

const READY_STATE_LABELS: Record<number, string> = {
  0: 'HAVE_NOTHING',
  1: 'HAVE_METADATA',
  2: 'HAVE_CURRENT_DATA',
  3: 'HAVE_FUTURE_DATA',
  4: 'HAVE_ENOUGH_DATA',
};

/**
 * Gather current ZEGO Live Stream state from the DOM and any known IDs.
 * Call from console: window.__ZEGO_DEBUG__() or __ZEGO_DEBUG__(roomId, streamId)
 */
export function getZegoLiveStreamDebugState(
  roomId?: string | null,
  streamId?: string | null
): ZegoLiveStreamDebugState {
  const video = document.getElementById('remote-video') as HTMLVideoElement | null;
  const container = document.getElementById('remote-stream-container');
  const hasVideo = !!video;
  const hasSrc = !!(video?.srcObject);
  const w = video?.videoWidth ?? 0;
  const h = video?.videoHeight ?? 0;
  const ready = video?.readyState ?? 0;

  let hint = '';
  if (!hasVideo) {
    hint = 'No video element (#remote-video). LiveSosView may not be mounted or stream not started.';
  } else if (!hasSrc || w === 0) {
    hint =
      "Video element has no srcObject or zero dimensions. Common causes: (1) Orchestrator log shows 'SOS cancelled' — host left, no stream to play. (2) Flutter app not publishing to this room as Host with stream ID sos_stream_<sosId>. (3) Express SDK startPlayingStream(streamID) returns MediaStream — we set video.srcObject = stream; if still no signal, check stream ID and room match.";
  } else {
    hint = 'Video signal OK. If you still do not see video, check z-index/visibility of #remote-stream-container.';
  }

  const state: ZegoLiveStreamDebugState = {
    roomId: roomId ?? null,
    streamId: streamId ?? null,
    videoElement: {
      found: hasVideo,
      id: video?.id ?? null,
      hasSrcObject: hasSrc,
      videoWidth: w,
      videoHeight: h,
      readyState: ready,
      readyStateLabel: READY_STATE_LABELS[ready] ?? `UNKNOWN(${ready})`,
    },
    hint,
    timestamp: new Date().toISOString(),
  };
  return state;
}

/**
 * Log debug state to console and return it. Use from console: __ZEGO_DEBUG__()
 */
export function logZegoLiveStreamDebug(roomId?: string | null, streamId?: string | null): ZegoLiveStreamDebugState {
  const state = getZegoLiveStreamDebugState(roomId, streamId);
  console.group('🔍 ZEGO Live Stream debug');
  console.log('Room ID (ZEGO):', state.roomId);
  console.log('Stream ID (expected from Flutter):', state.streamId);
  console.log('Video element:', state.videoElement);
  console.log('Hint:', state.hint);
  console.log('Timestamp:', state.timestamp);
  console.groupEnd();
  return state;
}

/**
 * Attach to window in dev so user can run __ZEGO_DEBUG__() or __ZEGO_DEBUG__(roomId, streamId) from console.
 */
export function attachZegoDebugToWindow(): void {
  if (typeof window !== 'undefined' && import.meta.env?.DEV) {
    (window as unknown as { __ZEGO_DEBUG__?: (roomId?: string, streamId?: string) => ZegoLiveStreamDebugState }).__ZEGO_DEBUG__ = (
      roomId?: string,
      streamId?: string
    ) => logZegoLiveStreamDebug(roomId, streamId);
  }
}
