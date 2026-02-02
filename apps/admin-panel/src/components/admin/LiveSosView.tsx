/**
 * LIVE SOS VIEW — ZEGOCLOUD Express SDK viewer-only component (Control Room)
 *
 * - RTC: ZEGO Express SDK (SDK only, no UIKit). Token from Orchestrator (POST rtc/zego/token).
 * - On remote stream ADD: engine.startPlayingStream(streamID) returns MediaStream → video.srcObject = stream; video.play().
 * - Admin is VIEWER ONLY: no camera, no microphone, no publish.
 * - Fail-safe: no stack traces; graceful empty state if producer not yet online.
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { joinRoomAsViewer, getZegoRoomId, getRawSosId } from '@/lib/services/zegoAdminRTC';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';
import { logZegoLiveStreamDebug } from '@/lib/debug/zegoLiveStreamDebug';
import { checkAuth } from '@/lib/utils/authUtils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Radio, XCircle, User, Phone, MapPin, Clock, AlertCircle } from 'lucide-react';

export type LiveSosConnectionStatus =
  | 'WAITING'   // joining or room joined, no stream yet
  | 'CONNECTED' // stream visible
  | 'DISCONNECTED'
  | 'RECONNECTING'
  | 'ERROR';

export interface LiveSosMetadata {
  userName?: string;
  phone?: string;
  location?: string;
  triggerTime?: string | Date;
  emergencyType?: string;
}

export interface LiveSosViewProps {
  sosId: string;
  onClose?: () => void;
  label?: string;
  /** SOS metadata for left panel (user, phone, location, trigger time) */
  metadata?: LiveSosMetadata | null;
  /** Room ID from API (get_active_sos / getSOSStreamInfo). Use as-is — must be sos_<uuid> (underscore). Hyphen causes kitToken error. */
  initialRoomId?: string | null;
}

const SOS_ENDED_MESSAGE =
  'This SOS is no longer active (cancelled or ended). You cannot join the live stream.';
const CONFIG_ERROR_MESSAGE =
  'ZEGOCLOUD token unavailable. Check: (1) Token request to smart-function with action rtc/zego/token. ' +
  '(2) If 401: backend may expect ORCHESTRATOR_AUTH_TOKEN — set VITE_ORCHESTRATOR_AUTH_TOKEN in .env or leave the secret unset. ' +
  '(3) Use an active SOS; 404/403 mean SOS not found or ended. See docs.';
const APP_ID_ERROR_MESSAGE =
  'ZEGO App ID required. Add VITE_ZEGO_APP_ID to your .env or .env.local (see env.example). Token from Orchestrator was received; Express SDK needs App ID to create engine.';
const CONNECTION_ERROR_MESSAGE = 'Could not connect to live stream. Check network or try again later.';

function formatTriggerTime(t?: string | Date): string {
  if (!t) return '—';
  const d = typeof t === 'string' ? new Date(t) : t;
  return isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function getConnectionStatusDisplay(status: LiveSosConnectionStatus): { label: string; className: string } {
  switch (status) {
    case 'WAITING':
      return { label: 'WAITING', className: 'text-amber-400' };
    case 'CONNECTED':
      return { label: 'CONNECTED', className: 'text-green-400' };
    case 'DISCONNECTED':
      return { label: 'DISCONNECTED', className: 'text-gray-400' };
    case 'RECONNECTING':
      return { label: 'RECONNECTING', className: 'text-amber-400' };
    case 'ERROR':
      return { label: 'ERROR', className: 'text-red-400' };
    default:
      return { label: 'WAITING', className: 'text-amber-400' };
  }
}

/** Create a plain HTMLVideoElement (no React fiber) so ZEGO SDK does not hit "Converting circular structure to JSON". */
function createPlainVideoElement(container: HTMLElement, onHasSignal?: () => void): HTMLVideoElement {
  const video = document.createElement('video');
  video.setAttribute('autoplay', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('id', 'remote-video');
  video.style.width = '100%';
  video.style.height = '100%';
  video.style.objectFit = 'contain';
  video.style.background = '#000';
  video.style.display = 'block';
  video.style.minHeight = '240px';
  if (onHasSignal) {
    video.addEventListener('loadeddata', () => { if (video.videoWidth > 0) onHasSignal(); });
    video.addEventListener('playing', () => { if (video.videoWidth > 0) onHasSignal(); });
  }
  container.appendChild(video);
  return video;
}

export default function LiveSosView({ sosId, onClose, label, metadata, initialRoomId }: LiveSosViewProps) {
  // ZEGO expects room sos_<uuid> and stream sos_stream_<uuid>. Display key sos-<uuid> must never be passed to ZEGO.
  const rawSosId = getRawSosId(sosId);
  const roomId = getZegoRoomId(rawSosId);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoContainerRef = useRef<HTMLDivElement>(null);
  const rawVideoRef = useRef<HTMLVideoElement | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<LiveSosConnectionStatus>('WAITING');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConfigError, setIsConfigError] = useState(false);
  const [streamPlaying, setStreamPlaying] = useState(false);
  /** True when we called startPlayingStream but video has no dimensions (host left or SOS ended). */
  const [noVideoSignal, setNoVideoSignal] = useState(false);
  /** Increment to retry join (e.g. after WebSocket/network error) without closing the view */
  const [retryTrigger, setRetryTrigger] = useState(0);
  const leaveRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  /** Strict Mode: cleanup sets this; we do NOT leave in .then so the surviving mount keeps the connection. */
  const _shouldLeaveRef = useRef(false);
  /** Join guard: skip only when already joined to this room (re-render); let Strict Mode second run await same promise. */
  const joinedRoomKeyRef = useRef<string | null>(null);
  const playingStreamIdRef = useRef<string | null>(null);

  const displayLabel = label ?? `SOS ${rawSosId}`;

  const leaveRoom = useCallback(() => {
    if (leaveRef.current) {
      leaveRef.current();
      leaveRef.current = null;
    }
    joinedRoomKeyRef.current = null;
    playingStreamIdRef.current = null;
    if (rawVideoRef.current?.parentNode) {
      rawVideoRef.current.parentNode.removeChild(rawVideoRef.current);
    }
    rawVideoRef.current = null;
    setStreamPlaying(false);
    setNoVideoSignal(false);
    setConnectionStatus('DISCONNECTED');
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      leaveRoom();
    };
  }, [leaveRoom]);

  useEffect(() => {
    if (!rawSosId?.trim() || !containerRef.current) return;

    const joinKey = `${rawSosId}|${initialRoomId ?? ''}`;
    if (joinedRoomKeyRef.current === joinKey && leaveRef.current) return; // already in this room (re-render guard)
    joinedRoomKeyRef.current = null;

    _shouldLeaveRef.current = false;
    const container = containerRef.current;
    setConnectionStatus('WAITING');
    setErrorMessage(null);
    setIsConfigError(false);

    let cancelled = false;

    (async () => {
      // Use logged-in admin user id for token request (do NOT use admin_${Date.now()})
      const auth = await checkAuth();
      const adminUserId = auth?.userId ?? 'admin-panel-viewer';

      // Use room_id from API as-is. Must be sos_<uuid> (underscore). Hyphen (sos-<uuid>) causes kitToken error.
      let roomIdFromOrchestrator: string | undefined;
      const rawFromProp = initialRoomId?.trim();
      if (rawFromProp) {
        roomIdFromOrchestrator = rawFromProp.startsWith('sos-') ? `sos_${rawFromProp.slice(4)}` : rawFromProp;
      }
      if (!roomIdFromOrchestrator) {
        try {
          const session = await orchestratorAPI.getSOSStreamInfo(rawSosId);
          const raw = (session?.room_id ?? (session as any)?.roomId)?.trim();
          if (raw) {
            roomIdFromOrchestrator = raw.startsWith('sos-') ? `sos_${raw.slice(4)}` : raw;
          }
        } catch (_) {
          // Proceed with fallback roomId (getZegoRoomId) so admin can still try to join
        }
      }
      if (cancelled) return;

      // Pass rawSosId so token request and ZEGO join always use full UUID (sosId prop may be prefixed)
      joinRoomAsViewer(rawSosId, {
        container,
        roomId: roomIdFromOrchestrator,
        userID: adminUserId,
        userName: 'Control Room',
        onJoin: () => {
          if (mountedRef.current) {
            setConnectionStatus('CONNECTED');
            setErrorMessage(null);
          }
        },
        onLeave: () => {
          if (mountedRef.current) {
            playingStreamIdRef.current = null;
            if (rawVideoRef.current?.parentNode) {
              try { rawVideoRef.current.parentNode.removeChild(rawVideoRef.current); } catch (_) {}
            }
            rawVideoRef.current = null;
            setStreamPlaying(false);
            setConnectionStatus('DISCONNECTED');
            leaveRef.current = null;
          }
        },
        onStreamUpdate: async (streamId: string, engine: import('zego-express-engine-webrtc').ZegoExpressEngine) => {
          if (!mountedRef.current || !engine) return;
          if (playingStreamIdRef.current === streamId) return;
          const container = videoContainerRef.current;
          if (!container) return;
          try {
            const onHasSignal = () => {
              if (mountedRef.current) setNoVideoSignal(false);
            };
            if (!rawVideoRef.current) {
              rawVideoRef.current = createPlainVideoElement(container, onHasSignal);
            } else {
              rawVideoRef.current.addEventListener('loadeddata', () => { if (rawVideoRef.current?.videoWidth) onHasSignal(); }, { once: true });
              rawVideoRef.current.addEventListener('playing', () => { if (rawVideoRef.current?.videoWidth) onHasSignal(); }, { once: true });
            }
            const videoEl = rawVideoRef.current;
            console.log('▶️ Playing stream via ZEGO Express SDK startPlayingStream:', streamId);
            // ZEGO Express SDK: startPlayingStream(streamID) returns Promise<MediaStream> — assign to video.srcObject
            const mediaStream = await engine.startPlayingStream(streamId);
            if (!mountedRef.current) return;
            if (playingStreamIdRef.current === streamId) return;
            videoEl.srcObject = mediaStream;
            videoEl.play().catch(() => {});
            playingStreamIdRef.current = streamId;
            if (mountedRef.current) {
              setStreamPlaying(true);
              setNoVideoSignal(false);
            }
            console.log('✅ Stream playing (srcObject set):', streamId);
            // Diagnostic after 1.5s: confirm if element received stream
            setTimeout(() => {
              if (!videoEl || !mountedRef.current) return;
              const hasSrc = !!(videoEl.srcObject);
              const w = videoEl.videoWidth;
              const h = videoEl.videoHeight;
              const ready = videoEl.readyState;
              if (!hasSrc || w === 0) {
                console.warn('[LiveSosView] No video signal after play:', { streamId, hasSrcObject: hasSrc, videoWidth: w, videoHeight: h, readyState: ready });
                console.warn('[LiveSosView] If Orchestrator logs show "SOS cancelled", host left — no stream to play. Use an active SOS. Run __ZEGO_DEBUG__(roomId, streamId) for full state.');
                logZegoLiveStreamDebug(roomId, streamId);
              } else {
                console.log('[LiveSosView] Video signal OK:', { streamId, videoWidth: w, videoHeight: h });
              }
            }, 1500);
          } catch (err) {
            console.error('❌ Error playing stream:', err);
          }
        },
        onError: (err) => {
          if (!mountedRef.current) return;
          setConnectionStatus('ERROR');
          const msg = err?.message ?? '';
          const isSosEnded = (err as any)?.code === 'SOS_ENDED_OR_CANCELLED' || /cancelled or ended|no longer active/i.test(msg);
          const isAppId = !isSosEnded && /VITE_ZEGO_APP_ID|appID|App ID/i.test(msg);
          const isConfig = !isSosEnded && !isAppId && /not configured|credentials|token|config/i.test(msg);
          setIsConfigError(isAppId || isConfig);
          setErrorMessage(
            isSosEnded ? SOS_ENDED_MESSAGE : isAppId ? APP_ID_ERROR_MESSAGE : isConfig ? CONFIG_ERROR_MESSAGE : CONNECTION_ERROR_MESSAGE
          );
        },
      })
        .then(({ leave }) => {
          // Do NOT call leave() here when cleanup ran (Strict Mode): surviving mount keeps the connection.
          if (mountedRef.current && !cancelled) {
            leaveRef.current = leave;
            joinedRoomKeyRef.current = joinKey;
          }
        })
        .catch((err) => {
          if (!mountedRef.current) return;
          setConnectionStatus('ERROR');
          const msg = err?.message ?? '';
          const isSosEnded = (err as any)?.code === 'SOS_ENDED_OR_CANCELLED' || /cancelled or ended|no longer active/i.test(msg);
          const isAppId = !isSosEnded && /VITE_ZEGO_APP_ID|appID|App ID/i.test(msg);
          const isConfig = !isSosEnded && !isAppId && /not configured|credentials|token|config/i.test(msg);
          setIsConfigError(isAppId || isConfig);
          setErrorMessage(
            isSosEnded ? SOS_ENDED_MESSAGE : isAppId ? APP_ID_ERROR_MESSAGE : isConfig ? CONFIG_ERROR_MESSAGE : CONNECTION_ERROR_MESSAGE
          );
        });
    })();

    return () => {
      cancelled = true;
      _shouldLeaveRef.current = true;
      const leave = leaveRef.current;
      leaveRef.current = null;
      joinedRoomKeyRef.current = null;
      if (leave) leave();
    };
  }, [rawSosId, initialRoomId, leaveRoom, retryTrigger]);

  // Detect "Stream playing" but no actual video (host left / SOS ended) — show hint after delay
  useEffect(() => {
    if (!streamPlaying || !rawVideoRef.current) {
      setNoVideoSignal(false);
      return;
    }
    const t = setTimeout(() => {
      const el = rawVideoRef.current;
      if (!el || !mountedRef.current) return;
      const hasSignal = el.videoWidth > 0 && el.videoHeight > 0;
      setNoVideoSignal(!hasSignal);
    }, 3000);
    return () => clearTimeout(t);
  }, [streamPlaying]);

  const handleClose = () => {
    leaveRoom();
    setErrorMessage(null);
    setIsConfigError(false);
    onClose?.();
  };

  const statusDisplay = getConnectionStatusDisplay(connectionStatus);

  return (
    <div className="flex w-full h-full min-h-[400px] bg-black rounded-lg overflow-hidden">
      {/* Left panel — SOS metadata */}
      <aside className="w-56 flex-shrink-0 bg-black/80 border-r border-white/10 flex flex-col p-4 gap-4">
        <div className="text-xs font-medium text-white/60 uppercase tracking-wider">SOS Details</div>
        <div className="space-y-3 text-sm">
          <div className="flex items-start gap-2">
            <User className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-white/50 text-xs">User</div>
              <div className="text-white truncate">{metadata?.userName ?? '—'}</div>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Phone className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-white/50 text-xs">Phone</div>
              <div className="text-white truncate">{metadata?.phone ?? '—'}</div>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <MapPin className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-white/50 text-xs">Location</div>
              <div className="text-white text-xs line-clamp-2">{metadata?.location ?? '—'}</div>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Clock className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-white/50 text-xs">Trigger time</div>
              <div className="text-white text-xs">{formatTriggerTime(metadata?.triggerTime)}</div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main area — video + overlay */}
      <div className="flex-1 relative flex flex-col min-w-0 bg-black">
        {/* Overlay: LIVE SOS badge, SOS ID, Room ID, connection status */}
        <div className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between p-3 bg-gradient-to-b from-black/80 to-transparent">
          <div className="flex items-center gap-3 flex-wrap">
            <Badge
              variant="destructive"
              className="flex items-center gap-1.5 font-semibold animate-pulse"
            >
              <Radio className="w-3.5 h-3.5" />
              LIVE SOS
            </Badge>
            <span className="text-white/90 text-sm font-medium" title={`Room: ${roomId}`}>
              {displayLabel}
            </span>
            <span className="text-white/50 text-xs font-mono">Room: {roomId}</span>
            <span className={`text-xs font-medium ${statusDisplay.className}`}>
              {statusDisplay.label}
            </span>
          </div>
          {onClose && (
            <Button
              variant="ghost"
              size="icon"
              className="text-white hover:bg-white/20 flex-shrink-0"
              onClick={handleClose}
              aria-label="Close live view"
            >
              <XCircle className="w-5 h-5" />
            </Button>
          )}
        </div>

        {/* ZEGO Express SDK join container — video element is created in remote-stream-container when stream is added */}
        <div
          ref={containerRef}
          className="flex-1 w-full h-full min-h-[360px] bg-black flex items-center justify-center"
        />

        {/* Container for remote stream — video element gets srcObject from engine.startPlayingStream(streamID) (Express SDK returns MediaStream) */}
        <div
          ref={videoContainerRef}
          id="remote-stream-container"
          className={`absolute inset-0 w-full h-full bg-black ${streamPlaying ? 'z-10' : 'z-0 opacity-0 pointer-events-none'}`}
          aria-hidden={!streamPlaying}
        />

        {/* WAITING overlay — joining or no stream yet */}
        {connectionStatus === 'WAITING' && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 pointer-events-none">
            <div className="flex flex-col items-center gap-3 text-white">
              <Loader2 className="w-10 h-10 animate-spin text-cyan-400" />
              <p className="text-sm">Joining live view...</p>
              <p className="text-xs text-white/70">Room: {roomId}</p>
            </div>
          </div>
        )}

        {/* CONNECTED but no stream yet — hint (hidden when streamPlaying) */}
        {connectionStatus === 'CONNECTED' && !streamPlaying && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 px-3 py-1.5 rounded bg-black/60 border border-white/10 pointer-events-none">
            <p className="text-xs text-white/70">
              No video yet? The user/victim app must join room <span className="font-mono text-cyan-300">{roomId}</span> as <strong>Host</strong> and publish camera + mic.
            </p>
          </div>
        )}

        {/* Stream "playing" but no video signal — host left or SOS cancelled (orchestrator logs: SOS cancelled) */}
        {streamPlaying && noVideoSignal && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 pointer-events-none">
            <div className="max-w-sm rounded-lg bg-amber-900/40 border border-amber-500/40 px-4 py-3 text-center">
              <p className="text-amber-200 font-medium text-sm">No video signal</p>
              <p className="text-amber-200/80 text-xs mt-1">
                Host may have left or SOS was cancelled. Check that the SOS is still active and the user app is publishing to room <span className="font-mono">{roomId}</span>.
              </p>
              <p className="text-white/50 text-xs mt-2">See Orchestrator logs for &quot;SOS cancelled&quot;.</p>
              <p className="text-cyan-300/80 text-xs mt-2 font-mono">Run __ZEGO_DEBUG__() in the console for debug details.</p>
            </div>
          </div>
        )}

        {/* ERROR overlay — fail-safe, no stack traces; Retry for WebSocket/network errors */}
        {connectionStatus === 'ERROR' && errorMessage && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-black/80">
            <div className="max-w-md w-full rounded-lg bg-gray-900/95 border border-red-500/30 p-6 text-center">
              <AlertCircle className="w-10 h-10 text-red-400 mx-auto mb-3" />
              <p className="text-white font-medium mb-1">Live stream unavailable</p>
              <p className="text-sm text-white/80 mb-4">{errorMessage}</p>
              {isConfigError && (
                <p className="text-xs text-white/50 mb-4">
                  Token is provided by Orchestrator New (POST rtc/zego/token). Check orchestrator logs or set fallback env (dev).
                </p>
              )}
              <div className="flex items-center justify-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setConnectionStatus('WAITING');
                    setErrorMessage(null);
                    setIsConfigError(false);
                    setRetryTrigger((t) => t + 1);
                  }}
                >
                  Retry
                </Button>
                {onClose && (
                  <Button variant="outline" size="sm" onClick={handleClose}>
                    Close
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right panel — placeholder (map / responder future-ready) */}
      <aside className="w-48 flex-shrink-0 bg-black/60 border-l border-white/10 flex flex-col items-center justify-center p-4">
        <div className="text-xs text-white/40 uppercase tracking-wider text-center">
          Map / Responder
        </div>
        <p className="text-xs text-white/30 mt-2 text-center">Coming soon</p>
      </aside>
    </div>
  );
}
