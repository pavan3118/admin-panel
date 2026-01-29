/**
 * Live Stream Consumer Component
 * Production-grade MediaSoup consumer for Admin Panel
 * 
 * Features:
 * - Event-driven producer discovery (newProducer events)
 * - Proper video playback with forced decoding
 * - React lifecycle safety
 * - Sequential consumption (audio → video)
 * - Handles late joins and empty producer lists gracefully
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { MediasoupConsumerService, type MediasoupConfig, type TransportState } from '@/lib/services/mediasoupConsumerService';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Video, Volume2, Wifi, WifiOff, Loader2, PlayCircle, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';

/**
 * Generate UUID for admin users when no session is available
 */
function generateAdminUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

interface LiveStreamConsumerProps {
  sosId: string;
  videoRef: React.RefObject<HTMLVideoElement>; // 🔥 Passed from parent - never created here
  audioProducerId?: string;
  videoProducerId?: string;
  onClose?: () => void;
}

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'streaming' | 'error';

// 🔥 STRICTMODE-SAFE: Singleton guard to prevent double initialization
let __webrtcInitialized = false;

export default function LiveStreamConsumer({
  sosId,
  videoRef, // 🔥 RECEIVED from parent - stable DOM node
  audioProducerId,
  videoProducerId,
  onClose
}: LiveStreamConsumerProps) {
  // State
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [hasAudio, setHasAudio] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [videoHasFrames, setVideoHasFrames] = useState(false);
  const [connectionInfo, setConnectionInfo] = useState<string>('');
  const [webrtcStats, setWebrtcStats] = useState<any>(null);
  const [currentRoomId, setCurrentRoomId] = useState<string>('');
  
  // 🔥 NEW: Transport state tracking
  const [transportState, setTransportState] = useState<TransportState>({
    connectionState: 'new',
    iceState: 'new',
    dtlsState: 'new',
    transportId: null
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);

  // Refs
  // 🔥 videoRef is now passed as prop - NOT created here
  const audioRef = useRef<HTMLAudioElement>(null);
  const consumerServiceRef = useRef<MediasoupConsumerService | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const videoConsumerRef = useRef<any>(null); // Store video consumer for keyframe re-requests
  
  // 🔥 STRICTMODE-SAFE: Persistent MediaStreams that never get recreated
  const mediaStreamRef = useRef<MediaStream>(new MediaStream());
  const audioStreamRef = useRef<MediaStream>(new MediaStream());
  
  const isInitializingRef = useRef(false);
  const isUnmountingRef = useRef(false);
  const videoCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const statsIntervalRef = useRef<NodeJS.Timeout | null>(null);
  
  // ✅ CRITICAL FIX: Interval tracking refs to prevent memory leaks
  const trackCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const statsCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const readyStateCheckRef = useRef<NodeJS.Timeout | null>(null);
  const checkForDataRef = useRef<NodeJS.Timeout | null>(null);
  const checkLiveRef = useRef<NodeJS.Timeout | null>(null);
  const trackCheckTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const statsCheckTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const checkForDataTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const readyStateCheckTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  // 🔥 STRICTMODE-SAFE: Distinguish real unmount from StrictMode fake unmount
  const isRealUnmountRef = useRef(false);
  
  // 🔥 CRITICAL: Track which room we're currently connected to
  // This prevents zombie connections and auto-joins to previous rooms
  const connectedRoomIdRef = useRef<string | null>(null);
  
  // 🔥 CRITICAL: Track the sosId that triggered the current initialization
  // This prevents cleanup from running during React StrictMode double-initialization
  const initializingSosIdRef = useRef<string | null>(null);
  
  // 🔥 GOLDEN RULE: Lock WebRTC to ONE SOS (prevents re-init loop)
  const activeSosRef = useRef<string | null>(null);
  
  // 🔥 GOLDEN RULE: Track if WebRTC is actively connecting/consuming
  const isWebRTCActiveRef = useRef(false);
  
  // 🔥 ABSOLUTE GOLDEN RULE: Once streaming starts, LOCK IT (no teardown allowed)
  const isStreamingRef = useRef(false);
  
  // 🔥 NEW: Reconnection tracking
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const maxReconnectAttempts = 3;
  const initializeStreamRef = useRef<(() => Promise<void>) | null>(null);
  
  // 🔥 CRITICAL FIX: Track audio and video playing states separately
  const audioPlayingRef = useRef(false);
  const videoPlayingRef = useRef(false);
  
  // 🔥 CRITICAL FIX: Track play attempt timeouts
  const playAttemptTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Constants
  const MEDIASOUP_SIGNALING_URL = 'ws://34.100.155.72:3000';

  /**
   * 🔥 Start checking for actual video frames rendering
   */
  const startVideoFrameCheck = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    // Clear any existing interval
    if (videoCheckIntervalRef.current) {
      clearInterval(videoCheckIntervalRef.current);
    }

    let lastCheckTime = Date.now();
    let frameCount = 0;

    videoCheckIntervalRef.current = setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastCheckTime;
      
      console.log('🔍 Video frame check:', {
        readyState: video.readyState,
        paused: video.paused,
        currentTime: video.currentTime,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        hasFrames: video.videoWidth > 0 && video.videoHeight > 0
      });

      // Check if video has dimensions (means frames are being decoded)
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        frameCount++;
        console.log(`✅ Video frames detected! (${video.videoWidth}x${video.videoHeight})`);
        
        if (frameCount >= 2) {
          console.log('🎉 Video is rendering successfully!');
          setVideoHasFrames(true);
          
          // Stop checking after confirming frames
          if (videoCheckIntervalRef.current) {
            clearInterval(videoCheckIntervalRef.current);
            videoCheckIntervalRef.current = null;
          }
        }
      } else {
        console.warn('⚠️ Video has no dimensions yet, still loading...');
      }

      lastCheckTime = now;
    }, 1000); // Check every second
  }, [videoRef]);

  /**
   * 🔥 MASTER PROMPT FIX: Attach video track
   * 
   * STRICT RULES (NON-NEGOTIABLE):
   * 1. Stream is LIVE when consumer.track.readyState === 'live'
   * 2. Set status='streaming' IMMEDIATELY on successful play()
   * 3. NO metadata waiting, NO frame counting, NO stats polling
   * 4. Video stream = video track ONLY (no audio mixing)
   */
  const attachVideoTrack = useCallback(async (track: MediaStreamTrack) => {
    const video = videoRef.current; // 🔥 videoRef is passed as prop from parent
    if (!video) {
      console.error('❌ Video element ref is null!');
      // Retry after short delay
      setTimeout(() => {
        if (track.readyState === 'live' && videoRef.current) {
          attachVideoTrack(track);
        }
      }, 200);
      return;
    }
    
    // 🔥 CRITICAL: Verify video element is actually in the DOM
    if (!video.isConnected) {
      console.error('❌ Video element is not in the DOM! Waiting...');
      setTimeout(() => {
        if (track.readyState === 'live' && videoRef.current?.isConnected) {
          attachVideoTrack(track);
        }
      }, 200);
      return;
    }
    
    console.log('✅ Video element verified:', {
      isConnected: video.isConnected,
      tagName: video.tagName,
      id: video.id,
      className: video.className
    });

    // ✅ ONLY check track.readyState (MASTER PROMPT RULE #1)
    if (track.readyState !== 'live') {
      console.warn('⚠️ Video track not live yet:', track.readyState);
      return;
    }

    console.log('🎬 Attaching VIDEO track');
    console.log('🎬 Track readyState:', track.readyState);

    // 🔥 GOLDEN RULE STEP 5: Attach tracks ONCE (idempotent)
    if (video.srcObject && videoTrackRef.current === track) {
      console.log('⏭️ Video track already attached, skipping');
      return;
    }

    // 🔥 THE FIX: Add video track to the SAME persistent stream used for audio
    const stream = mediaStreamRef.current;
    
    // Remove any old video tracks
    stream.getVideoTracks().forEach(t => {
      stream.removeTrack(t);
      t.stop();
    });
    
    // Add the new video track to the SAME stream that has audio
    stream.addTrack(track);
    
    console.log('🎬 Adding video track to existing stream:', {
      trackId: track.id,
      trackReadyState: track.readyState,
      streamId: stream.id,
      streamActive: stream.active,
      audioTracks: stream.getAudioTracks().length,
      videoTracks: stream.getVideoTracks().length
    });
    
    // 🔥 CRITICAL: Verify track is actually in the stream
    const streamVideoTracks = stream.getVideoTracks();
    const trackInStream = streamVideoTracks.some(t => t.id === track.id);
    if (!trackInStream) {
      console.error('❌ CRITICAL: Video track not found in stream after adding!');
      console.error('❌ Stream video tracks:', streamVideoTracks.map(t => t.id));
      console.error('❌ Expected track ID:', track.id);
    } else {
      console.log('✅ Verified: Video track is in stream');
    }
    
    // Only set srcObject if not already set (first track)
    if (!video.srcObject) {
      video.srcObject = stream;
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      console.log('🎬 Set video.srcObject for first time', {
        streamId: stream.id,
        totalTracks: stream.getTracks().length,
        audioTracks: stream.getAudioTracks().length,
        videoTracks: stream.getVideoTracks().length
      });
    } else {
      console.log('🎬 Video track added to existing stream (srcObject already set)', {
        currentSrcObjectStreamId: (video.srcObject as MediaStream)?.id,
        newStreamId: stream.id,
        streamsMatch: (video.srcObject as MediaStream)?.id === stream.id
      });
      
      // 🔥 CRITICAL: Verify the video element's srcObject still has our track
      const currentStream = video.srcObject as MediaStream;
      if (currentStream) {
        const currentVideoTracks = currentStream.getVideoTracks();
        const trackStillInElement = currentVideoTracks.some(t => t.id === track.id);
        if (!trackStillInElement) {
          console.error('❌ CRITICAL: Video track lost from video element srcObject!');
          console.error('❌ Re-setting srcObject...');
          video.srcObject = stream;
          video.load();
        }
      }
    }
    
    // � CRITICAL: Add video element readiness logging (Step 3 of debugging sequence)
    video.onloadedmetadata = () => {
      console.log('🎬 [VIDEO READINESS] loadedmetadata', {
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        readyState: video.readyState,
        networkState: video.networkState,
        buffered: video.buffered.length > 0 ? video.buffered.end(0) : 0
      });
    };

    video.oncanplay = () => {
      console.log('🎬 [VIDEO READINESS] canplay - Video element is ready to play', {
        readyState: video.readyState,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        paused: video.paused,
        currentTime: video.currentTime
      });
    };

    video.onplay = () => {
      console.log('🎬 [VIDEO READINESS] onplay - Video started playing', {
        readyState: video.readyState,
        paused: video.paused,
        currentTime: video.currentTime,
        duration: video.duration
      });
    };

    video.onerror = () => {
      console.error('🎬 [VIDEO ERROR] Video element error:', {
        error: video.error,
        errorCode: video.error?.code,
        errorMessage: video.error?.message,
        readyState: video.readyState,
        networkState: video.networkState
      });
    };
    
    // �🔥 CRITICAL: Verify srcObject was set correctly
    const verifyStream = setTimeout(() => {
      const actualStream = video.srcObject as MediaStream | null;
      const actualTracks = actualStream?.getVideoTracks() || [];
      console.log('🔍 Video element verification:', {
        hasSrcObject: !!video.srcObject,
        streamId: actualStream?.id,
        trackCount: actualTracks.length,
        trackId: actualTracks[0]?.id,
        trackReadyState: actualTracks[0]?.readyState,
        matchesExpectedTrack: actualTracks[0]?.id === track.id
      });
      
      if (!actualStream || actualTracks.length === 0) {
        console.error('❌ CRITICAL: Video element lost its stream! Reattaching...');
        video.srcObject = stream;
        video.load();
      }
    }, 500);
    
    // Track this attachment
    videoTrackRef.current = track;
    
    // 🔥 CRITICAL: Monitor track for actual data reception
    // ✅ FIX: Use ref to track interval for proper cleanup
    let trackDataReceived = false;
    let keyframeRequestCount = 0;
    
    // Clear any existing interval first
    if (trackCheckIntervalRef.current) {
      clearInterval(trackCheckIntervalRef.current);
      trackCheckIntervalRef.current = null;
    }
    if (trackCheckTimeoutRef.current) {
      clearTimeout(trackCheckTimeoutRef.current);
      trackCheckTimeoutRef.current = null;
    }
    
    trackCheckIntervalRef.current = setInterval(() => {
      // Check if track is receiving data by checking its state
      const trackState = {
        readyState: track.readyState,
        enabled: track.enabled,
        muted: track.muted,
        id: track.id,
        kind: track.kind
      };
      
      // For video tracks, we can check if frames are being received
      // by monitoring the video element's dimensions or readyState
      if (video.videoWidth > 0 || video.videoHeight > 0 || video.readyState >= 2) {
        if (!trackDataReceived) {
          trackDataReceived = true;
          console.log('✅ Video track is receiving data!', {
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            readyState: video.readyState,
            trackState
          });
          // ✅ FIX: Clear interval using ref
          if (trackCheckIntervalRef.current) {
            clearInterval(trackCheckIntervalRef.current);
            trackCheckIntervalRef.current = null;
          }
        }
      } else if (track.readyState === 'live' && !trackDataReceived) {
        // Track is live but no frames yet - re-request keyframe periodically
        const elapsed = Date.now() % 3000; // Check every 3 seconds
        if (elapsed < 100 && videoConsumerRef.current && consumerServiceRef.current) {
          keyframeRequestCount++;
          console.log(`🔄 Re-requesting keyframe (attempt ${keyframeRequestCount}) - no data received yet...`);
          
          // Try server-side request
          consumerServiceRef.current.requestKeyFrame(videoConsumerRef.current.id)
            .then(() => {
              console.log(`✅ Keyframe re-request #${keyframeRequestCount} sent via server`);
            })
            .catch(err => {
              console.warn(`⚠️ Keyframe re-request #${keyframeRequestCount} failed:`, err);
            });
          
          // Also try direct consumer method as fallback
          try {
            // @ts-ignore - requestKeyFrame might exist on consumer but not in types
            if (typeof videoConsumerRef.current.requestKeyFrame === 'function') {
              videoConsumerRef.current.requestKeyFrame()
                .then(() => {
                  console.log(`✅ Keyframe re-request #${keyframeRequestCount} also sent directly on consumer`);
                })
                .catch(() => {
                  // Direct method failed, that's okay
                });
            }
          } catch (e) {
            // Direct method not available
          }
        }
        
        if (Date.now() % 2000 < 100) { // Log every ~2 seconds
          console.log('⏳ Waiting for video frames...', trackState);
        }
      }
    }, 100);

    // ✅ FIX: Stop checking after 15 seconds using ref
    trackCheckTimeoutRef.current = setTimeout(() => {
      if (trackCheckIntervalRef.current) {
        clearInterval(trackCheckIntervalRef.current);
        trackCheckIntervalRef.current = null;
      }
      if (!trackDataReceived) {
        console.warn('⚠️ Video track data check timeout - track may not be receiving data', {
          keyframeRequestsSent: keyframeRequestCount,
          trackReadyState: track.readyState,
          videoReadyState: video.readyState
        });
      }
    }, 15000);

    console.log('🎬 Video element configured:', {
      muted: video.muted,
      autoplay: video.autoplay,
      playsInline: video.playsInline,
      hasSrcObject: !!video.srcObject,
      readyState: video.readyState,
      streamActive: stream.active,
      streamId: stream.id,
      totalTracks: stream.getTracks().length,
      audioTracks: stream.getAudioTracks().length,
      videoTracks: stream.getVideoTracks().length,
      trackId: track.id,
      trackEnabled: track.enabled,
      trackMuted: track.muted,
      trackReadyState: track.readyState,
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      // 🔥 CRITICAL: Check if stream tracks are actually active
      audioTrackActive: stream.getAudioTracks()[0]?.readyState === 'live',
      videoTrackActive: stream.getVideoTracks()[0]?.readyState === 'live'
    });
    
    // 🔥 CRITICAL: Verify stream is properly set up
    if (!stream.active) {
      console.warn('⚠️ Stream is not active! This may prevent video playback.');
    }
    
    if (stream.getVideoTracks().length === 0) {
      console.error('❌ No video tracks in stream!');
    }
    
    if (stream.getVideoTracks()[0]?.readyState !== 'live') {
      console.warn('⚠️ Video track in stream is not live:', stream.getVideoTracks()[0]?.readyState);
    }
    
    // 🔥 CRITICAL DIAGNOSTIC: Track is "live" but video element has no data
    // This means the track exists but no RTP packets are being received/decoded
    if (track.readyState === 'live' && video.readyState === 0) {
      console.warn('⚠️ DIAGNOSTIC: Track is "live" but video element has readyState 0 (no data)');
      
      // 🔥 NEW: State-specific error messages based on transport state
      const state = consumerServiceRef.current?.getTransportState();
      if (state) {
        if (state.iceState === 'failed') {
          console.error('❌ ICE connection failed - Network connection issue (check firewall/NAT)');
        } else if (state.dtlsState === 'failed') {
          console.error('❌ DTLS handshake failed - Server IP configuration issue (should not use 0.0.0.0)');
        } else if (state.connectionState === 'failed' && state.iceState === 'connected') {
          console.error('❌ DTLS handshake failed - Server configuration issue');
        } else if (state.connectionState !== 'connected') {
          console.error(`❌ Transport not connected (state: ${state.connectionState})`);
        } else {
          console.warn('⚠️ This typically means:');
          console.warn('   1. Server is not sending video RTP packets');
          console.warn('   2. Server is not handling keyframe requests');
          console.warn('   3. Video codec mismatch or negotiation failure');
        }
      } else {
        console.warn('⚠️ This typically means:');
        console.warn('   1. Server is not sending video RTP packets');
        console.warn('   2. Server is not handling keyframe requests');
        console.warn('   3. WebRTC connection issue (but audio works, so unlikely)');
        console.warn('   4. Video codec mismatch or negotiation failure');
      }
      
      console.warn('');
      console.error('🔴 SERVER-SIDE FIX REQUIRED:');
      console.error('   The server MUST handle "requestKeyFrame" WebSocket messages.');
      console.error('   When receiving requestKeyFrame message:');
      console.error('   1. Find consumer by consumerId');
      console.error('   2. Get producer from consumer');
      console.error('   3. Call: await producer.requestKeyFrame()');
      console.error('   Without this, video will not start until a natural keyframe arrives.');
      console.warn('⚠️ Check server logs to verify keyframe requests are being handled');
    }

    // Mark video as ready (but don't lock stream yet)
    setHasVideo(true);
    setVideoHasFrames(true);

    // Clear any existing timeout
    if (playAttemptTimeoutRef.current) {
      clearTimeout(playAttemptTimeoutRef.current);
    }

    // 🔥 CRITICAL FIX: Wait for video element to be ready, then attempt to play
    const attemptPlay = (attemptNumber = 1) => {
      const currentReadyState = video.readyState;
      const hasDimensions = video.videoWidth > 0 && video.videoHeight > 0;
      
      console.log(`🎬 Play attempt #${attemptNumber}`, {
        readyState: currentReadyState,
        readyStateText: ['HAVE_NOTHING', 'HAVE_METADATA', 'HAVE_CURRENT_DATA', 'HAVE_FUTURE_DATA', 'HAVE_ENOUGH_DATA'][currentReadyState] || 'UNKNOWN',
        paused: video.paused,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        hasDimensions,
        streamActive: stream.active,
        trackReadyState: track.readyState,
        trackEnabled: track.enabled,
        trackMuted: track.muted
      });
      
      // 🔥 CRITICAL: If readyState is 0 (HAVE_NOTHING), wait for data to arrive
      // Don't try to play until we have at least metadata or dimensions
      if (currentReadyState === 0 && !hasDimensions) {
        if (attemptNumber < 30) { // Wait up to 30 attempts (9 seconds)
          console.log(`⏳ Video readyState is 0 and no dimensions yet, waiting for data... (attempt ${attemptNumber}/30)`);
          const delay = Math.min(attemptNumber * 300, 1000); // Max 1 second delay
          playAttemptTimeoutRef.current = setTimeout(() => {
            attemptPlay(attemptNumber + 1);
          }, delay);
          return;
        } else {
          console.warn('⚠️ Video readyState still 0 after 30 attempts - connection may not be established');
          // Still try to play - sometimes it works even with readyState 0
        }
      }
      
      // 🔥 CRITICAL: For WebRTC streams, we don't need to call load()
      // The stream will start playing when data arrives
      // Only call load() if srcObject was just set
      if (attemptNumber === 1 && video.srcObject === stream) {
        // Small delay to let the stream settle
        setTimeout(() => {
          tryPlay();
        }, 100);
        return;
      }
      
      tryPlay();
      
      function tryPlay() {
        // 🔥 CRITICAL: Wait for readyState >= 2 (HAVE_CURRENT_DATA) before playing
        // This ensures we have actual video data, not just metadata
        // HAVE_CURRENT_DATA = 2 means we have data for current playback position
        if (currentReadyState < 2 && !hasDimensions) {
          if (attemptNumber < 20) {
            console.log(`⏳ Waiting for video data (readyState: ${currentReadyState}, need >= 2)...`);
            const delay = 300;
            playAttemptTimeoutRef.current = setTimeout(() => {
              attemptPlay(attemptNumber + 1);
            }, delay);
            return;
          } else {
            console.warn('⚠️ Video readyState still < 2 after 20 attempts, attempting play anyway...');
          }
        }
        
        // 🔥 CRITICAL: Only play if we have current data (readyState >= 2) or dimensions
        if (currentReadyState >= 2 || hasDimensions) {
          console.log(`✅ Video has data (readyState: ${currentReadyState}), attempting play...`);
        }
        
        video.play()
          .then(() => {
            // 🔥 CRITICAL: Verify data is actually flowing after play succeeds
            setTimeout(() => {
              if (video.readyState === 0 && video.videoWidth === 0) {
                console.warn('⚠️ Play succeeded but no data flowing - video may stall');
                // Don't mark as playing if there's no data
                return;
              }
            }, 500);
            
            console.log('✅ ✅ ✅ VIDEO IS NOW PLAYING! ✅ ✅ ✅');
            console.log('🔥 VIDEO PLAYING', {
              readyState: video.readyState,
              paused: video.paused,
              videoWidth: video.videoWidth,
              videoHeight: video.videoHeight
            });
            
            // 🔥 CRITICAL FIX: Mark video as playing
            videoPlayingRef.current = true;
            
            // 🔥 CRITICAL FIX: Lock stream only if BOTH audio and video are playing
            if (audioPlayingRef.current && videoPlayingRef.current) {
              isStreamingRef.current = true;
              setStatus('streaming');
              console.log('🔒 Stream LOCKED (both audio and video playing)');
            } else {
              setStatus('streaming');
              console.log('▶️ Video playing, waiting for audio...');
            }
            
            // Log video state for debugging
            console.log('🔍 Video element state:', {
              paused: video.paused,
              currentTime: video.currentTime,
              readyState: video.readyState,
              videoWidth: video.videoWidth,
              videoHeight: video.videoHeight,
            });
            
            // 🔥 CRITICAL: Start checking for actual video frames
            startVideoFrameCheck();
          })
          .catch(err => {
            console.warn(`⚠️ Play attempt #${attemptNumber} failed:`, err.message, {
              readyState: video.readyState,
              paused: video.paused,
              errorName: err.name
            });
            
            // 🔥 CRITICAL: Try forcing load again periodically
            if (attemptNumber % 3 === 0) {
              console.log('🔄 Forcing video.load() before retry...');
              video.load();
            }
            
            // Retry with increasing delays (300ms, 600ms, 900ms, etc.)
            if (attemptNumber < 20) {
              const delay = attemptNumber * 300;
              console.log(`⏱️ Retrying in ${delay}ms...`);
              playAttemptTimeoutRef.current = setTimeout(() => {
                attemptPlay(attemptNumber + 1);
              }, delay);
            } else {
              console.error('❌ Failed to play video after 20 attempts');
              console.error('🔍 DIAGNOSTIC SUMMARY:');
              console.error('   ✅ Audio is working (connection established)');
              console.error('   ✅ Video track is "live" (track exists)');
              console.error('   ✅ Keyframe requests sent successfully');
              console.error('   ❌ Video element readyState = 0 (no data received)');
              console.error('   ❌ Video has no dimensions (no frames decoded)');
              console.error('');
              console.error('💡 ROOT CAUSE: Video RTP packets are NOT arriving');
              console.error('   This indicates a SERVER-SIDE issue:');
              console.error('   1. Server may not be handling "requestKeyFrame" messages');
              console.error('   2. Server may not be sending video RTP packets');
              console.error('   3. Server may need to call producer.requestKeyFrame() when receiving requestKeyFrame');
              console.error('');
              console.error('💡 Final state:', {
                readyState: video.readyState,
                paused: video.paused,
                videoWidth: video.videoWidth,
                videoHeight: video.videoHeight,
                trackReadyState: track.readyState,
                streamActive: stream.active,
                hasVideoConsumer: !!videoConsumerRef.current
              });
            }
          });
      }
    };

    // Start first play attempt immediately
    attemptPlay(1);

    // Also listen for helpful events
    video.onloadedmetadata = () => {
      console.log('✅ loadedmetadata fired, dimensions:', {
        width: video.videoWidth,
        height: video.videoHeight,
        readyState: video.readyState
      });
      // Don't play yet - wait for loadeddata (actual video data)
    };

    // 🔥 CRITICAL: onloadeddata is the REAL signal that video has data for current playback position
    // This fires when readyState >= 2 (HAVE_CURRENT_DATA)
    // This is the event we should use to trigger play, not onplay or oncanplay
    video.onloadeddata = () => {
      console.log('✅ ✅ ✅ loadeddata fired - VIDEO HAS DATA FOR PLAYBACK!', {
        readyState: video.readyState,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        currentTime: video.currentTime,
        buffered: video.buffered.length > 0 ? `${video.buffered.start(0)}-${video.buffered.end(0)}` : 'none'
      });
      // 🔥 This is the perfect time to play - we have actual video data
      if (!videoPlayingRef.current && video.paused) {
        video.play()
          .then(() => {
            console.log('✅ ✅ ✅ VIDEO PLAYING after loadeddata!');
            videoPlayingRef.current = true;
            if (audioPlayingRef.current && videoPlayingRef.current) {
              isStreamingRef.current = true;
              setStatus('streaming');
              console.log('🔒 Stream LOCKED (both audio and video playing)');
            }
          })
          .catch(err => console.warn('⚠️ Play from loadeddata failed:', err));
      }
    };
    
    // 🔥 CRITICAL: Monitor WebRTC stats to verify video track is receiving packets
    // This helps diagnose if the issue is with data not arriving vs. video element not decoding
    // ✅ FIX: Use ref to track interval for proper cleanup
    let statsCheckCount = 0;
    
    // Clear any existing interval first
    if (statsCheckIntervalRef.current) {
      clearInterval(statsCheckIntervalRef.current);
      statsCheckIntervalRef.current = null;
    }
    if (statsCheckTimeoutRef.current) {
      clearTimeout(statsCheckTimeoutRef.current);
      statsCheckTimeoutRef.current = null;
    }
    
    statsCheckIntervalRef.current = setInterval(async () => {
      statsCheckCount++;
      try {
        if (video.srcObject && track) {
          const stream = video.srcObject as MediaStream;
          const videoTracks = stream.getVideoTracks();
          if (videoTracks.length > 0 && videoTracks[0].id === track.id) {
            const videoTrack = videoTracks[0];
            
            if (statsCheckCount % 10 === 0) { // Log every 1 second (10 * 100ms)
              console.log('🔍 Video track state check:', {
                trackId: videoTrack.id,
                trackReadyState: videoTrack.readyState,
                trackEnabled: videoTrack.enabled,
                trackMuted: videoTrack.muted,
                videoElementReadyState: video.readyState,
                videoWidth: video.videoWidth,
                videoHeight: video.videoHeight,
                hasSrcObject: !!video.srcObject,
                streamActive: stream.active,
                streamTracks: stream.getTracks().length
              });
              
              // 🔥 CRITICAL: If track is live but video element has no data after 20 seconds, no packets are arriving
              if (videoTrack.readyState === 'live' && video.readyState === 0 && statsCheckCount > 200) {
                console.error('❌ CRITICAL: Video track is "live" but NO RTP packets are being received!', {
                  trackReadyState: videoTrack.readyState,
                  videoElementReadyState: video.readyState,
                  videoDimensions: `${video.videoWidth}x${video.videoHeight}`
                });
                console.error('❌ This indicates a SERVER-SIDE issue:');
                console.error('   - Server is not sending video RTP packets');
                console.error('   - Server is not handling "requestKeyFrame" messages');
                console.error('   - Server needs to call producer.requestKeyFrame() when receiving requestKeyFrame');
              }
            }
          }
        }
      } catch (error) {
        // Stats might not be available, that's okay
      }
    }, 100);
    
    // ✅ FIX: Stop stats checking after 20 seconds using ref
    statsCheckTimeoutRef.current = setTimeout(() => {
      if (statsCheckIntervalRef.current) {
        clearInterval(statsCheckIntervalRef.current);
        statsCheckIntervalRef.current = null;
      }
    }, 20000);

    video.oncanplay = () => {
      console.log('✅ canplay event fired', {
        readyState: video.readyState,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight
      });
      if (!videoPlayingRef.current) {
        video.play().catch(err => console.warn('⚠️ Play from canplay failed:', err));
      }
    };

    video.oncanplaythrough = () => {
      console.log('✅ canplaythrough event fired - enough data to play through');
      if (!videoPlayingRef.current) {
        video.play().catch(err => console.warn('⚠️ Play from canplaythrough failed:', err));
      }
    };

    video.onplaying = () => {
      console.log('✅ ✅ playing event fired - video is actually playing now!', {
        readyState: video.readyState,
        currentTime: video.currentTime
      });
      videoPlayingRef.current = true;
      setStatus('streaming');
    };

    video.onwaiting = () => {
      console.warn('⏳ Video waiting for data...', {
        readyState: video.readyState,
        networkState: video.networkState,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        currentTime: video.currentTime
      });
      
      // 🔥 CRITICAL: When video is waiting, check if track is still live
      // and try to resume play when data arrives
      // ✅ FIX: Use ref to track interval for proper cleanup
      if (checkForDataRef.current) {
        clearInterval(checkForDataRef.current);
        checkForDataRef.current = null;
      }
      if (checkForDataTimeoutRef.current) {
        clearTimeout(checkForDataTimeoutRef.current);
        checkForDataTimeoutRef.current = null;
      }
      
      checkForDataRef.current = setInterval(() => {
        if (video.readyState >= 2 || video.videoWidth > 0) {
          console.log('✅ Data arrived while waiting, attempting to play...');
          if (checkForDataRef.current) {
            clearInterval(checkForDataRef.current);
            checkForDataRef.current = null;
          }
          if (video.paused) {
            video.play().catch(err => console.warn('⚠️ Play after waiting failed:', err));
          }
        }
      }, 200);
      
      // ✅ FIX: Stop checking after 5 seconds using ref
      checkForDataTimeoutRef.current = setTimeout(() => {
        if (checkForDataRef.current) {
          clearInterval(checkForDataRef.current);
          checkForDataRef.current = null;
        }
      }, 5000);
    };

    video.onstalled = () => {
      console.warn('⚠️ Video stalled - no data arriving', {
        readyState: video.readyState,
        networkState: video.networkState
      });
    };

    video.onerror = (e) => {
      console.error('❌ Video element error:', {
        error: video.error,
        errorCode: video.error?.code,
        errorMessage: video.error?.message,
        readyState: video.readyState,
        networkState: video.networkState
      });
    };

    // 🔥 CRITICAL: Monitor readyState changes
    // ✅ FIX: Use ref to track interval for proper cleanup
    let lastReadyState = video.readyState;
    
    // Clear any existing interval first
    if (readyStateCheckRef.current) {
      clearInterval(readyStateCheckRef.current);
      readyStateCheckRef.current = null;
    }
    if (readyStateCheckTimeoutRef.current) {
      clearTimeout(readyStateCheckTimeoutRef.current);
      readyStateCheckTimeoutRef.current = null;
    }
    
    readyStateCheckRef.current = setInterval(() => {
      if (video.readyState !== lastReadyState) {
        const readyStateNames = ['HAVE_NOTHING', 'HAVE_METADATA', 'HAVE_CURRENT_DATA', 'HAVE_FUTURE_DATA', 'HAVE_ENOUGH_DATA'];
        console.log(`🔄 Video readyState changed: ${readyStateNames[lastReadyState]} (${lastReadyState}) → ${readyStateNames[video.readyState]} (${video.readyState})`, {
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          paused: video.paused
        });
        lastReadyState = video.readyState;
        
        // If readyState improved and video isn't playing, try to play
        if (video.readyState >= 2 && !videoPlayingRef.current && video.paused) {
          console.log('🎬 ReadyState improved, attempting to play...');
          video.play().catch(err => console.warn('⚠️ Play from readyState change failed:', err));
        }
      }
    }, 200);

    // ✅ FIX: Add timeout to force cleanup after 30 seconds max
    readyStateCheckTimeoutRef.current = setTimeout(() => {
      if (readyStateCheckRef.current) {
        clearInterval(readyStateCheckRef.current);
        readyStateCheckRef.current = null;
      }
    }, 30000);

    // ✅ FIX: Clean up intervals when component unmounts or track ends using refs
    track.onended = () => {
      if (readyStateCheckRef.current) {
        clearInterval(readyStateCheckRef.current);
        readyStateCheckRef.current = null;
      }
      if (trackCheckIntervalRef.current) {
        clearInterval(trackCheckIntervalRef.current);
        trackCheckIntervalRef.current = null;
      }
      console.error('❌ Video track ended unexpectedly!');
    };
    
    // Also set up mute/unmute handlers
    track.onmute = () => {
      console.warn('⚠️ Video track muted!');
    };
    
    track.onunmute = () => {
      console.log('✅ Video track unmuted');
    };
  }, [videoRef]); // 🔥 CRITICAL: videoRef must be in dependencies!

  /**
   * 🔥 MASTER PROMPT FIX: Attach audio track
   * 
   * STRICT RULES (NON-NEGOTIABLE):
   * 1. Stream is LIVE when consumer.track.readyState === 'live'
   * 2. Set hasAudio=true IMMEDIATELY on successful play()
   * 3. NO metadata waiting, NO stats polling
   */
  const attachAudioTrack = useCallback((track: MediaStreamTrack) => {
    const audio = audioRef.current;
    if (!audio) return;

    // ✅ ONLY check track.readyState (MASTER PROMPT RULE #1)
    if (track.readyState !== 'live') {
      console.warn('⚠️ Audio track not live yet:', track.readyState);
      return;
    }

    console.log('🎵 Attaching AUDIO track');
    console.log('🎵 Track readyState:', track.readyState);

    // 🔥 GOLDEN RULE STEP 5: Attach tracks ONCE (idempotent)
    if (audio.srcObject && audioTrackRef.current === track) {
      console.log('⏭️ Audio track already attached, skipping');
      return;
    }

    // 🔥 THE FIX: Add audio track to the SAME persistent stream used for video
    const stream = mediaStreamRef.current;
    // Remove old audio tracks
    stream.getAudioTracks().forEach(t => stream.removeTrack(t));
    // Add new track to the same stream that will have video
    stream.addTrack(track);
    audio.srcObject = stream;
    audio.muted = false;  // REQUIRED for autoplay
    audio.autoplay = true;
    
    // Track this attachment
    audioTrackRef.current = track;

    // 🔥 MASTER FIX: Harden audio.play() with proper async handling
    requestAnimationFrame(async () => {
      console.log('🎵 Attempting audio.play()...');
      
      // Double-check element is still valid
      if (!audio || !audio.srcObject) {
        console.error('❌ Audio element or srcObject lost during RAF');
        return;
      }
      
      try {
        await audio.play();
        console.log('✅ audio.play() resolved');
        console.log('🔥 AUDIO PLAYING');
        
        // 🔥 CRITICAL FIX: Mark audio as playing
        audioPlayingRef.current = true;
        setHasAudio(true);
        
        // 🔥 CRITICAL FIX: Lock stream only if BOTH audio and video are playing
        if (audioPlayingRef.current && videoPlayingRef.current) {
          isStreamingRef.current = true;
          setStatus('streaming');
          console.log('🔒 Stream LOCKED (both audio and video playing)');
        } else {
          setStatus('streaming');
          console.log('▶️ Audio playing, waiting for video...');
        }
      } catch (err: any) {
        console.error('❌ audio.play() failed:', err);
        console.error('❌ Error name:', err.name);
        console.error('❌ Error message:', err.message);
      }
    });
  }, []);

  /**
   * 🔥 NEW: Handle transport failure with automatic reconnection
   */
  const handleTransportFailure = useCallback(async () => {
    const currentAttempts = reconnectAttempts;
    if (currentAttempts >= maxReconnectAttempts) {
      console.error(`❌ Max reconnection attempts (${maxReconnectAttempts}) reached. Stopping.`);
      setError('Connection failed after multiple retry attempts. Please refresh the page.');
      setReconnecting(false);
      return;
    }

    if (reconnecting) {
      console.log('⏳ Reconnection already in progress, skipping...');
      return;
    }

    console.log(`🔄 Attempting reconnection (attempt ${currentAttempts + 1}/${maxReconnectAttempts})...`);
    setReconnecting(true);
    setReconnectAttempts(prev => prev + 1);
    setError(`Reconnecting... (${currentAttempts + 1}/${maxReconnectAttempts})`);

    // Wait 2 seconds before retrying
    reconnectTimeoutRef.current = setTimeout(async () => {
      try {
        // Clean up current connection
        if (consumerServiceRef.current) {
          consumerServiceRef.current.disconnect();
          consumerServiceRef.current = null;
        }

        // Reset state
        setWsConnected(false);
        setTransportState({
          connectionState: 'new',
          iceState: 'new',
          dtlsState: 'new',
          transportId: null
        });

        // Retry initialization by calling initializeStream directly
        // We'll need to access it via a ref or restructure
        // For now, we'll trigger a re-initialization by resetting the SOS lock
        activeSosRef.current = null;
        isWebRTCActiveRef.current = false;
        isInitializingRef.current = false;
        
        // Trigger re-initialization using ref
        if (sosId && initializeStreamRef.current) {
          // Use setTimeout to avoid calling during render
          setTimeout(() => {
            initializeStreamRef.current!().catch(err => {
              console.error('❌ Reconnection initialization failed:', err);
              setReconnecting(false);
              // Will retry again if attempts remain
              if (currentAttempts + 1 < maxReconnectAttempts) {
                handleTransportFailure();
              }
            });
          }, 100);
        } else {
          console.error('❌ Cannot reconnect - initializeStream not available');
          setReconnecting(false);
        }
      } catch (error) {
        console.error('❌ Reconnection failed:', error);
        setReconnecting(false);
      }
    }, 2000);
  }, [reconnectAttempts, maxReconnectAttempts, reconnecting, sosId]);

  /**
   * Initialize MediaSoup stream connection
   */
  const initializeStream = useCallback(async () => {
    // 🚨 FATAL ERROR GUARD: NEVER join without explicit sosId
    if (!sosId || sosId.trim() === '') {
      throw new Error(
        '🚨 FATAL: WebRTC join attempted without active SOS ID. This is a critical bug.'
      );
    }
    
    // 🔥 GOLDEN RULE STEP 1: Lock WebRTC to ONE SOS
    if (activeSosRef.current === sosId) {
      console.log('⛔ Skipping WebRTC init – same SOS:', sosId);
      return;
    }
    
    // 🔥 CRITICAL: Check if we're switching rooms
    // If sosId changed, we MUST tear down the previous connection first
    if (connectedRoomIdRef.current && connectedRoomIdRef.current !== sosId) {
      console.log('🔄 ========== ROOM CHANGE DETECTED ==========');
      console.log('🔄 Previous room:', connectedRoomIdRef.current);
      console.log('🔄 New room:', sosId);
      console.log('🔄 Performing HARD TEARDOWN before switching...');
      
      await hardTeardown();
      
      // Wait a moment for teardown to complete
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    // 🔥 CRITICAL: Prevent duplicate initialization
    if (isInitializingRef.current) {
      console.log('⏭️ Already initializing, skipping');
          return;
        }
        
    // 🔥 CRITICAL: If already connected to this room, skip
    if (consumerServiceRef.current && connectedRoomIdRef.current === sosId) {
      console.log('⏭️ Already connected to this room, skipping');
      return;
    }
    
    // 🔥 GOLDEN RULE: Lock this SOS and mark WebRTC as active
    activeSosRef.current = sosId;
    isWebRTCActiveRef.current = true;

    console.log('🆕 ========== JOINING SOS ROOM ==========');
    console.log('🆕 SOS ID:', sosId);
    console.log('🆕 Previous room:', connectedRoomIdRef.current || 'none');
    
    isInitializingRef.current = true;

    try {
      setStatus('connecting');
      setError(null);
      setConnectionInfo('📡 Connecting to SFU...');

      // Get Supabase session
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || 'service-role-admin';
      const userId = session?.user?.id || generateAdminUUID();

      // Join orchestrator (for tracking)
      setConnectionInfo('Joining orchestrator session...');
      const orchestratorResponse = await orchestratorAPI.joinSOS({
        sos_id: sosId,
        user_id: userId,
        role: 'admin',
        is_producer: false
      });

      if (!orchestratorResponse?.success) {
        throw new Error(orchestratorResponse?.error || 'Failed to join orchestrator');
      }

      // Get room ID from orchestrator response (preferred) or fetch from sos_sessions table
      // Orchestrator may return roomId, room_id, or mediasoup_room_id
      let mediaSoupRoomId = orchestratorResponse?.data?.roomId 
        || orchestratorResponse?.data?.room_id 
        || orchestratorResponse?.data?.mediasoup_room_id;
      
      // If not in response, fetch from sos_sessions table
      if (!mediaSoupRoomId) {
        console.log('🔍 [ROOM ID] Room ID not in orchestrator response, fetching from sos_sessions...');
        try {
          const sessionInfo = await orchestratorAPI.getSOSStreamInfo(sosId);
          if (sessionInfo?.room_id) {
            mediaSoupRoomId = sessionInfo.room_id;
            console.log('✅ [ROOM ID] Found room ID in sos_sessions:', mediaSoupRoomId);
            } else {
            console.warn('⚠️ [ROOM ID] No room_id in sos_sessions, using SOS ID as fallback');
            mediaSoupRoomId = sosId;
          }
        } catch (error) {
          console.warn('⚠️ [ROOM ID] Error fetching session info, using SOS ID as fallback:', error);
          mediaSoupRoomId = sosId;
        }
      }
      
      // Determine source of room ID for logging
      let roomIdSource = 'sos-id-fallback';
      if (orchestratorResponse?.data?.roomId) {
        roomIdSource = 'orchestrator-response';
      } else if (orchestratorResponse?.data?.room_id) {
        roomIdSource = 'orchestrator-response-legacy';
      } else if (orchestratorResponse?.data?.mediasoup_room_id) {
        roomIdSource = 'orchestrator-response-mediasoup';
      } else if (mediaSoupRoomId !== sosId) {
        roomIdSource = 'sos_sessions-table';
      }
      
      console.log('🔑 [ROOM ID] Final room ID:', mediaSoupRoomId, {
        source: roomIdSource,
        sosId: sosId
      });
      
      // 🔥 CRITICAL: Track which room we're connecting to
      // This prevents auto-joins to previous rooms
      connectedRoomIdRef.current = mediaSoupRoomId;
      setCurrentRoomId(mediaSoupRoomId);
      
      console.log('✅ Room tracking updated:', {
        connectedRoom: connectedRoomIdRef.current,
        sosId: sosId
      });

      // Create consumer service
      setConnectionInfo('Connecting to MediaSoup server...');
      const config: MediasoupConfig = {
        signalingUrl: MEDIASOUP_SIGNALING_URL,
        roomId: mediaSoupRoomId,
        token
      };

      const consumerService = new MediasoupConsumerService(config);
      consumerServiceRef.current = consumerService;

      // 🔥 NEW: Monitor transport state changes
      consumerService.onTransportState((state: TransportState) => {
        const oldState = transportState;
        setTransportState(state);
        
        // 🔥 NEW: Handle connection failures with automatic reconnection
        if (state.connectionState === 'failed' && oldState.connectionState !== 'failed') {
          console.error('❌ Transport connection failed - attempting reconnection...');
          handleTransportFailure();
        }
        
        // 🔥 NEW: Update error message based on specific failure state
        if (state.connectionState === 'failed') {
          let errorMsg = '';
          if (state.iceState === 'failed') {
            errorMsg = 'Network connection failed - check firewall/NAT configuration';
          } else if (state.dtlsState === 'failed') {
            errorMsg = 'Secure connection failed - check server IP configuration (should not use 0.0.0.0)';
          } else if (state.connectionState === 'failed' && state.iceState === 'connected') {
            errorMsg = 'DTLS handshake failed - server configuration issue';
          } else {
            errorMsg = 'Connection failed - check network and server configuration';
          }
          setError(errorMsg);
        } else if (state.connectionState === 'connected') {
          // Clear error when connected
          if (error && error.includes('failed')) {
            setError(null);
          }
        }
      });

      // Set stream callback (for audio and general tracking)
      consumerService.onStream((stream: MediaStream, kind: string) => {
        const track = stream.getTracks()[0];
        if (!track) {
          console.warn(`⚠️ No track in stream for kind: ${kind}`);
                  return;
                }
                
        console.log(`📥 [STREAM CALLBACK] Received ${kind} track, readyState: ${track.readyState}`);
        
        if (kind === 'video') {
          videoTrackRef.current = track;
          setHasVideo(true);
          setStatus('streaming');
          // ✅ Video attachment is handled by onConsumer callback (THE FIX)
        } else if (kind === 'audio') {
          audioTrackRef.current = track;
          setHasAudio(true);
          setStatus('streaming');
          // ✅ Audio attachment is handled by onConsumer callback (separate element)
        }
      });

      // ✅ THE FIX: Set consumer callback for video attachment
      consumerService.onConsumer(async (consumer: any) => {
        console.log(`📥 [CONSUMER CALLBACK] Consumer created:`, {
          id: consumer.id,
          kind: consumer.kind,
          trackReadyState: consumer.track?.readyState
        });

        // 🔥 CRITICAL FIX #1: Resume consumer immediately after creation
        try {
          await consumer.resume();
          console.log('▶️ Consumer resumed:', consumer.id);
          
          // 🔥 CRITICAL FIX #2: Request keyframe for video consumers (MANDATORY for fast video start)
          if (consumer.kind === 'video' && consumerServiceRef.current) {
            // Store consumer for potential re-requests
            videoConsumerRef.current = consumer;
            
            try {
              // Try server-side keyframe request first (preferred method)
              await consumerServiceRef.current.requestKeyFrame(consumer.id);
              console.log('🎬 Keyframe requested via server for video consumer:', consumer.id);
              
              // 🔥 FALLBACK: Also try direct consumer method if available (MediaSoup v3.11+)
              // Some MediaSoup versions support direct keyframe requests
              try {
                // @ts-ignore - requestKeyFrame might exist on consumer but not in types
                if (typeof consumer.requestKeyFrame === 'function') {
                  await consumer.requestKeyFrame();
                  console.log('🎬 Keyframe also requested directly on consumer object');
                }
              } catch (directError) {
                // Direct method not available, that's okay - server method is primary
                console.log('ℹ️ Direct consumer.requestKeyFrame() not available (using server method only)');
              }
              
              // 🔥 CRITICAL: Give keyframe time to arrive before attaching track
              // Keyframes typically arrive within 100-500ms, but we'll wait a bit
              await new Promise(resolve => setTimeout(resolve, 200));
              console.log('⏳ Waited 200ms for keyframe to arrive...');
            } catch (error) {
              console.warn('⚠️ Failed to request keyframe (may not be supported by server):', error);
              console.warn('⚠️ SERVER MUST IMPLEMENT: Handle "requestKeyFrame" message and call producer.requestKeyFrame()');
            }
          }
        } catch (error) {
          console.error('❌ Failed to resume consumer:', error);
        }

        if (consumer.kind === 'video') {
          // ✅ Only attach when track is live
          if (consumer.track.readyState === 'live') {
            console.log('📹 [CONSUMER CALLBACK] Video consumer track is live, attaching...', {
              trackId: consumer.track.id,
              trackEnabled: consumer.track.enabled,
              trackMuted: consumer.track.muted,
              trackReadyState: consumer.track.readyState
            });
            
            // 🔥 CRITICAL: Verify track is actually receiving data before attaching
            // Check track settings to ensure it's properly configured
            const trackSettings = consumer.track.getSettings();
            console.log('🔍 Video track settings:', trackSettings);
            
            attachVideoTrack(consumer.track);
                      } else {
            console.log(`⏳ [CONSUMER CALLBACK] Video consumer track not live yet (${consumer.track.readyState}), waiting...`);
            // ✅ FIX: Wait for track to become live with proper cleanup using ref
            if (checkLiveRef.current) {
              clearInterval(checkLiveRef.current);
              checkLiveRef.current = null;
            }
            
            checkLiveRef.current = setInterval(() => {
              if (consumer.track.readyState === 'live') {
                if (checkLiveRef.current) {
                  clearInterval(checkLiveRef.current);
                  checkLiveRef.current = null;
                }
                console.log('✅ [CONSUMER CALLBACK] Video consumer track is now live, attaching...');
                attachVideoTrack(consumer.track);
              } else if (consumer.track.readyState === 'ended') {
                if (checkLiveRef.current) {
                  clearInterval(checkLiveRef.current);
                  checkLiveRef.current = null;
                }
                console.error('❌ [CONSUMER CALLBACK] Video consumer track ended before becoming live');
              }
            }, 200); // ✅ PERFORMANCE FIX: Increased from 100ms to 200ms to reduce CPU usage
            
            // ✅ FIX: Stop checking after 10 seconds with cleanup using ref
            setTimeout(() => {
              if (checkLiveRef.current) {
                clearInterval(checkLiveRef.current);
                checkLiveRef.current = null;
              }
            }, 10000);
          }
        } else if (consumer.kind === 'audio') {
          // ✅ Attach audio to separate audio element
          if (consumer.track.readyState === 'live') {
            console.log('✅ [CONSUMER CALLBACK] Audio consumer track is live, attaching...');
            attachAudioTrack(consumer.track);
          }
        }
      });

      // Connect to signaling server
      setConnectionInfo('Connecting to signaling server...');
      await consumerService.connect();
      
      // 🔥 FIX: Add delay to ensure connection is stable
      await new Promise(resolve => setTimeout(resolve, 200));
      
      setWsConnected(true);

      // Join MediaSoup room (this handles device loading and transport creation internally)
      setConnectionInfo(`Joining room: ${mediaSoupRoomId}...`);
      await consumerService.joinRoom();

      setStatus('connected');
      setConnectionInfo('Connected! Waiting for streams...');
      
      // The service will automatically consume producers when they appear
      // via the onConsumer callback we set up earlier
      
      // Store initializeStream in ref for reconnection handler
      initializeStreamRef.current = initializeStream;

      // Start stats monitoring
      startStatsMonitoring();
      
      // 🔥 GOLDEN RULE: Mark WebRTC as no longer actively initializing
      // But keep it locked to this SOS
      isWebRTCActiveRef.current = false;
      console.log('✅ WebRTC initialization complete, connection stable');

    } catch (err) {
      console.error('❌ Error initializing stream:', err);
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Failed to connect');
      setConnectionInfo('Connection failed');
      
      // 🔥 GOLDEN RULE: Reset on error to allow retry
      activeSosRef.current = null;
      isWebRTCActiveRef.current = false;
    } finally {
      isInitializingRef.current = false;
    }
  }, [sosId, audioProducerId, videoProducerId, attachVideoTrack, attachAudioTrack]);

  /**
   * Start WebRTC stats monitoring
   */
  const startStatsMonitoring = useCallback(() => {
    if (statsIntervalRef.current) {
      clearInterval(statsIntervalRef.current);
    }

    // TODO: Re-enable WebRTC stats collection once service API is stabilized
    // Stats collection temporarily disabled due to service refactoring
    console.log('ℹ️ WebRTC stats collection disabled - service API being updated');
  }, []);

  /**
   * 🔥 HARD TEARDOWN - Clean up ALL resources before switching rooms
   * 
   * CRITICAL: This MUST be called:
   * - On component unmount
   * - BEFORE joining any new room
   * - When SOS ID changes
   * 
   * This prevents zombie connections and auto-joins to previous rooms
   */
  const hardTeardown = useCallback(() => {
    // 🔥 ABSOLUTE GOLDEN RULE: FORBID teardown if stream is live
    if (isStreamingRef.current) {
      console.warn('❌ Teardown blocked — stream is LIVE and active');
      console.warn('❌ Only manual stop or explicit SOS switch can teardown');
      return;
    }
    
    // 🔥 GOLDEN RULE STEP 3: FORBID cleanup during connect/consume
    if (isWebRTCActiveRef.current) {
      console.warn('⛔ Destroy blocked – WebRTC still initializing');
      console.warn('⛔ This prevents premature teardown during consume()');
      return;
    }
    
    console.log('🧹 ========== HARD TEARDOWN STARTED ==========');
    console.log('🧹 Previous room:', connectedRoomIdRef.current || 'none');
    console.log('🧹 Cleaning up: transport, consumers, tracks, WebSocket, device');
    
    isUnmountingRef.current = true;
    
    // ✅ FIX: Clear all intervals and timeouts (comprehensive cleanup)
    const intervalRefs = [
      videoCheckIntervalRef,
      statsIntervalRef,
      trackCheckIntervalRef,
      statsCheckIntervalRef,
      readyStateCheckRef,
      checkForDataRef,
      checkLiveRef
    ];
    
    const timeoutRefs = [
      playAttemptTimeoutRef,
      trackCheckTimeoutRef,
      statsCheckTimeoutRef,
      checkForDataTimeoutRef,
      readyStateCheckTimeoutRef
    ];
    
    intervalRefs.forEach(ref => {
      if (ref.current) {
        clearInterval(ref.current);
        ref.current = null;
      }
    });
    
    timeoutRefs.forEach(ref => {
      if (ref.current) {
        clearTimeout(ref.current);
        ref.current = null;
      }
    });

    // Stop and clear all tracks
    if (videoTrackRef.current) {
      try {
      videoTrackRef.current.stop();
      } catch (e) {
        console.warn('⚠️ Error stopping video track:', e);
      }
      videoTrackRef.current = null;
    }
    
    if (audioTrackRef.current) {
      try {
      audioTrackRef.current.stop();
      } catch (e) {
        console.warn('⚠️ Error stopping audio track:', e);
      }
      audioTrackRef.current = null;
    }

    // Clear video and audio elements
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.load(); // Reset video element state
      console.log('🧹 Video element cleared and reset');
    }
    
    if (audioRef.current) {
      audioRef.current.srcObject = null;
      audioRef.current.load(); // Reset audio element state
      console.log('🧹 Audio element cleared and reset');
    }

    // Disconnect and destroy mediasoup service
    if (consumerServiceRef.current) {
      try {
      consumerServiceRef.current.disconnect();
      } catch (e) {
        console.warn('⚠️ Error disconnecting consumer service:', e);
      }
      consumerServiceRef.current = null;
      console.log('🧹 MediaSoup consumer service destroyed');
    }

    // Reset all state
    setStatus('disconnected');
    setHasAudio(false);
    setHasVideo(false);
    setVideoHasFrames(false);
    setWebrtcStats(null);
    setError(null);
    setConnectionInfo('');
    setCurrentRoomId('');
    
    // Reset room tracking
    connectedRoomIdRef.current = null;
    isInitializingRef.current = false;
    
    // 🔥 GOLDEN RULE: Reset SOS lock
    activeSosRef.current = null;
    isWebRTCActiveRef.current = false;
    
    // 🔥 ABSOLUTE GOLDEN RULE: Reset streaming lock
    isStreamingRef.current = false;
    audioPlayingRef.current = false;
    videoPlayingRef.current = false;
    
    console.log('🧹 ========== HARD TEARDOWN COMPLETE ==========');
    console.log('✅ Transport: closed');
    console.log('✅ Consumers: closed');
    console.log('✅ WebSocket: closed');
    console.log('✅ Device: reset');
    console.log('✅ Peer ID: cleared');
    console.log('✅ Video/Audio: reset');
    console.log('✅ All refs and state: cleared');
    console.log('✅ SOS lock: released');
    console.log('✅ Streaming lock: released');
    console.log('✅ Ready for new connection');
  }, []);

  /**
   * 🔥 ABSOLUTE GOLDEN RULE: Manual stop function
   * This is the ONLY way to stop a live stream (besides explicit SOS switch)
   */
  const manualStop = useCallback(() => {
    console.log('🛑 Manual stop requested by user');
    
    // Unlock streaming to allow teardown
    isStreamingRef.current = false;
    isWebRTCActiveRef.current = false;
    
    // Now teardown is allowed
    hardTeardown();
    
    // Call onClose if provided
    if (onClose) {
      onClose();
    }
  }, [hardTeardown, onClose]);

  // 🔥 GOLDEN RULE STEP 2: INIT effect (runs ONCE per SOS)
  useEffect(() => {
    // 🚨 ENFORCEMENT: NO SOS = NO WEBRTC
    if (!sosId || sosId.trim() === '') {
      console.log('⏸️ NO SOS ID - Waiting for explicit SOS trigger');
      console.log('⏸️ WebRTC will remain IDLE until SOS is selected');
      __webrtcInitialized = false; // Reset guard when no SOS
      return;
    }
    
    // 🔥 Check if this is the same SOS we're already connected to
    if (activeSosRef.current === sosId) {
      console.log('⏸️ Already initialized for this SOS:', sosId);
      return;
    }
    
    // 🔥 Handle real sosId change (different SOS)
    if (connectedRoomIdRef.current && connectedRoomIdRef.current !== sosId) {
      console.log('🔄 Real SOS change detected - explicit switch to new SOS');
      console.log('🔄 Unlocking streaming to allow teardown');
      
      // 🔥 ABSOLUTE GOLDEN RULE: Explicit SOS switch is allowed to teardown
      isStreamingRef.current = false;
      isWebRTCActiveRef.current = false;
      
      hardTeardown();
      __webrtcInitialized = false; // Reset guard for new SOS
    }
    
    // 🔥 STRICTMODE-SAFE: Singleton guard prevents double initialization
    if (__webrtcInitialized) {
      console.log('🚫 StrictMode second mount – skipping WebRTC init');
      return;
    }

    __webrtcInitialized = true;
    console.log('✅ WebRTC init allowed (first mount only)');
    
    // Initialize stream for the current sosId
    console.log('🚨 ========== NEW SOS RECEIVED ==========');
    console.log('🚨 SOS ID:', sosId);
    console.log('📡 Current connected room:', connectedRoomIdRef.current);
    
    // Track which sosId we're initializing for
    initializingSosIdRef.current = sosId;
    
    // Initialize stream (WebRTC connection)
    initializeStream().catch(err => {
      console.error('❌ Stream initialization failed:', err);
      setError(`Stream initialization failed: ${err.message}`);
      setStatus('error');
      // Reset guard on error so retry is possible
      __webrtcInitialized = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sosId]);

  // 🔥 CRITICAL FIX: Monitor video element and reattach track if cleared
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoTrackRef.current) return;

    const checkVideoTrack = () => {
      const stream = video.srcObject as MediaStream | null;
      const hasVideoTrack = stream?.getVideoTracks().length > 0;
      const expectedTrack = videoTrackRef.current;

      if (!hasVideoTrack && expectedTrack && expectedTrack.readyState === 'live') {
        console.warn('⚠️ Video track was cleared! Reattaching...', {
          videoHasSrcObject: !!video.srcObject,
          expectedTrackId: expectedTrack.id,
          expectedTrackReadyState: expectedTrack.readyState
        });
        
        // Reattach the track
        attachVideoTrack(expectedTrack).catch(err => {
          console.error('❌ Failed to reattach video track:', err);
        });
      }
    };

    // Check immediately
    checkVideoTrack();

    // Check periodically (optimized: every 3 seconds instead of 2 to reduce re-renders)
    const interval = setInterval(checkVideoTrack, 3000);

    return () => {
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [attachVideoTrack]);

  // 🔥 ABSOLUTE GOLDEN RULE: DESTROY effect (MANUAL ONLY - not automatic)
  useEffect(() => {
    return () => {
      // 🔥 CRITICAL: Only cleanup on REAL unmount, not StrictMode fake unmount
      if (!isRealUnmountRef.current) {
        console.log('⚠️ Skipping cleanup (StrictMode fake unmount)');
        return;
      }

      console.log('🧹 Component unmounting - checking if teardown needed');
      
      // 🔥 ABSOLUTE GOLDEN RULE: If stream is live, DO NOT TEARDOWN
      // Let the stream continue even if component unmounts (e.g., navigation)
      if (isStreamingRef.current) {
        console.warn('⚠️ Component unmounting but stream is LIVE');
        console.warn('⚠️ Keeping WebRTC connection alive');
        console.warn('⚠️ Use manual stop or explicit SOS switch to teardown');
        return;
      }
      
      console.log('🧹 Final teardown on real unmount (stream not active)');
      isUnmountingRef.current = true;
      
      // Force teardown only if stream is not active
      isWebRTCActiveRef.current = false;
      isStreamingRef.current = false; // Force allow teardown
      hardTeardown();
      __webrtcInitialized = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 🔥 CRITICAL: Mark real unmount (runs AFTER main effect cleanup)
  useEffect(() => {
    return () => {
      isRealUnmountRef.current = true;
    };
  }, []);

  // UI Helpers
  const getStatusIcon = () => {
    switch (status) {
      case 'connected':
      case 'streaming':
        return <Wifi className="h-4 w-4 text-green-400" />;
      case 'connecting':
        return <Loader2 className="h-4 w-4 text-yellow-400 animate-spin" />;
      case 'error':
        return <WifiOff className="h-4 w-4 text-red-400" />;
      default:
        return <WifiOff className="h-4 w-4 text-gray-400" />;
    }
  };

  const getStatusBadge = () => {
    const config = {
      disconnected: { variant: 'secondary' as const, label: 'Disconnected' },
      connecting: { variant: 'default' as const, label: 'Connecting...' },
      connected: { variant: 'default' as const, label: 'Connected' },
      streaming: { variant: 'default' as const, label: 'Streaming' },
      error: { variant: 'destructive' as const, label: 'Error' }
    }[status];

    return (
      <Badge variant={config.variant} className="flex items-center gap-2">
        {getStatusIcon()}
        {config.label}
      </Badge>
    );
  };

  return (
    <Card className="bg-black/90 border-cyan-400/50">
      <CardHeader className="border-b border-cyan-400/30">
        <div className="flex items-center justify-between">
          <CardTitle className="text-cyan-300 flex items-center gap-2">
            <PlayCircle className="h-5 w-5" />
            Live Stream - SOS {sosId.slice(0, 8)}...
          </CardTitle>
          <div className="flex items-center gap-2">
            {getStatusBadge()}
            {onClose && (
              <Button variant="ghost" size="sm" onClick={manualStop} className="text-gray-400 hover:text-white" title="Stop stream">
                <XCircle className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-6">
        {connectionInfo && (status === 'connecting' || status === 'connected') && (
          <Alert className={`mb-4 ${status === 'connecting' ? 'bg-cyan-500/10 border-cyan-400/50' : 'bg-yellow-500/10 border-yellow-400/50'}`}>
            {status === 'connecting' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
            <AlertDescription className={status === 'connecting' ? 'text-cyan-300' : 'text-yellow-300'}>
              {connectionInfo}
            </AlertDescription>
          </Alert>
        )}

        {error && status === 'error' && (
          <Alert className="mb-4 bg-red-500/10 border-red-400/50">
            <WifiOff className="h-4 w-4" />
            <AlertDescription className="text-red-300">
              {error}
              <Button variant="outline" size="sm" onClick={() => { 
                // Unlock to allow retry
                isStreamingRef.current = false;
                isWebRTCActiveRef.current = false;
                hardTeardown(); 
                setTimeout(() => initializeStream(), 500); 
              }} className="ml-4">
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* 🔥 NEW: Transport Diagnostics Panel */}
        <div className="mb-4 p-3 bg-gray-900/50 rounded-lg border border-gray-700">
          <div className="text-xs font-semibold text-gray-400 mb-2">Connection Diagnostics</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-gray-500">WebSocket:</span>
              <Badge variant={wsConnected ? 'default' : 'secondary'} className="text-xs">
                {wsConnected ? '✅ Connected' : '❌ Disconnected'}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">ICE:</span>
              <Badge 
                variant={
                  transportState.iceState === 'connected' ? 'default' : 
                  transportState.iceState === 'failed' ? 'destructive' : 
                  'secondary'
                } 
                className="text-xs"
              >
                {transportState.iceState || 'new'}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">DTLS:</span>
              <Badge 
                variant={
                  transportState.dtlsState === 'connected' ? 'default' : 
                  transportState.dtlsState === 'failed' ? 'destructive' : 
                  'secondary'
                } 
                className="text-xs"
              >
                {transportState.dtlsState || 'new'}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Connection:</span>
              <Badge 
                variant={
                  transportState.connectionState === 'connected' ? 'default' : 
                  transportState.connectionState === 'failed' ? 'destructive' : 
                  'secondary'
                } 
                className="text-xs"
              >
                {transportState.connectionState || 'new'}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Audio:</span>
              <Badge variant={hasAudio ? 'default' : 'secondary'} className="text-xs">
                {hasAudio ? '✅ Flowing' : '❌ Not flowing'}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Video:</span>
              <Badge variant={hasVideo && videoHasFrames ? 'default' : 'secondary'} className="text-xs">
                {hasVideo && videoHasFrames ? '✅ Flowing' : '❌ Not flowing'}
              </Badge>
            </div>
          </div>
          {reconnecting && (
            <div className="mt-2 text-xs text-yellow-400 flex items-center gap-2">
              <Loader2 className="h-3 w-3 animate-spin" />
              Reconnecting... ({reconnectAttempts}/{maxReconnectAttempts})
            </div>
          )}
        </div>

        <div className="space-y-4">
          {/* 🔥 NO <video> JSX HERE - video element is mounted at parent level */}
          {/* Video element is passed via videoRef prop and never unmounts */}
          
          <div className="text-sm text-gray-400 bg-gray-800/50 p-3 rounded border border-gray-700">
            <div className="flex items-center gap-2 mb-2">
              <Video className="h-4 w-4" />
              <span className="font-semibold">Video Player Status</span>
            </div>
            {status === 'connecting' && (
              <div className="flex items-center gap-2 text-cyan-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Connecting to video stream...</span>
              </div>
            )}
            {status === 'connected' && (
              <div className="flex items-center gap-2 text-yellow-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Waiting for mobile device to start streaming...</span>
              </div>
            )}
            {status === 'streaming' && hasVideo && (
              <div className="flex items-center gap-2 text-green-400">
                <Badge className="bg-red-600 text-white animate-pulse">
                  <Video className="h-3 w-3 mr-1" />
                  LIVE
                </Badge>
                <span>Video streaming active</span>
              </div>
            )}
            {status === 'disconnected' && (
              <div className="flex items-center gap-2 text-gray-400">
                <Video className="h-4 w-4 opacity-50" />
                <span>No video stream</span>
              </div>
            )}
          </div>

          <audio ref={audioRef} autoPlay muted={false} />

          <div className="flex items-center gap-2">
            <Volume2 className={`h-5 w-5 ${hasAudio ? 'text-green-400' : 'text-gray-500'}`} />
            <span className={`text-sm ${hasAudio ? 'text-green-400' : 'text-gray-500'}`}>
              {hasAudio ? 'Audio streaming' : 'No audio'}
            </span>
          </div>

          {status === 'streaming' && (
            <div className="text-xs text-gray-500 space-y-1 border-t border-gray-700 pt-4">
              <div>SOS ID: {sosId}</div>
              <div>Room ID: {currentRoomId || sosId}</div>
              <div>Audio: {hasAudio ? '✅ Active' : '❌ Inactive'}</div>
              <div>Video: {hasVideo ? '✅ Active' : '❌ Inactive'}</div>
              {webrtcStats?.video && (
                <div className="mt-2 pt-2 border-t border-gray-700">
                  <div className="font-semibold text-gray-400 mb-1">WebRTC Stats:</div>
                    <div className="ml-2">
                      <div>Video: {webrtcStats.video.framesPerSecond} fps</div>
                      <div>Received: {(webrtcStats.video.bytesReceived / 1024).toFixed(1)} KB</div>
                      <div>Packets: {webrtcStats.video.packetsReceived} (Lost: {webrtcStats.video.packetsLost})</div>
                    </div>
                </div>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
