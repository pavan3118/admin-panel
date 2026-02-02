/**
 * LEGACY WEBRTC / MEDIASOUP SFU — DISABLED (Replaced by ZEGOCLOUD)
 * getMediaSoupAdminHandler() returns a stub so callers (e.g. mediasoupStreamChecker) do not throw.
 * All active MediaSoup/WebRTC logic is disabled; admin uses ZEGOCLOUD UI Kit only.
 *
 * Original: MediaSoup Admin Handler, orchestrator-new, consume SOS streams via SFU.
 */

import { MediaSoupAdminClient, MediaTrack } from './mediasoupAdminClient';
import { orchestratorAPI, JoinSOSResponse } from './orchestratorAPI';
import { refreshAdminSession } from '@/lib/utils/authUtils';

export interface MediaSoupConnection {
  sosId: string;
  roomId: string;
  videoElement: HTMLVideoElement | null;
  audioElement: HTMLAudioElement | null;
  videoTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
  connectionState: string;
  joinedAt: Date;
  signalingEndpoint: string;
  reconnectAttempts?: number;
  isReconnecting?: boolean;
  streamStatus?: {
    hasVideo: boolean;
    hasAudio: boolean;
    videoReceiving: boolean;
    audioReceiving: boolean;
    videoTrackState?: MediaStreamTrackState;
    audioTrackState?: MediaStreamTrackState;
  };
  waitingForStream?: boolean;
  waitingForStreamSince?: Date;
}

export class MediaSoupAdminHandler {
  private clients: Map<string, MediaSoupAdminClient> = new Map(); // Map<sosId, client>
  private activeConnections: Map<string, MediaSoupConnection> = new Map(); // Map<sosId, connection>
  private adminId: string;
  private reconnectAttempts: Map<string, number> = new Map(); // Map<sosId, attempts>
  private maxReconnectAttempts: number = 5;
  private reconnectTimeouts: Map<string, NodeJS.Timeout> = new Map(); // Map<sosId, timeout>
  private joinSOSTimeouts: Map<string, NodeJS.Timeout> = new Map(); // Map<sosId, timeout> for debouncing

  constructor(adminId: string) {
    this.adminId = adminId;
  }

  /**
   * Initialize the handler
   */
  async initialize(): Promise<void> {
    console.log('🔧 Initializing MediaSoup Admin Handler...');
    console.log(`Admin ID: ${this.adminId}`);
    console.log('✅ MediaSoup Admin Handler initialized');
  }

  /**
   * Join SOS to start viewing stream (supports multiple concurrent rooms)
   * 
   * @param sosId - SOS event ID
   * @param leaveExisting - If true, leave existing connections before joining (default: false for multi-room support)
   * @param debounceMs - Debounce delay in milliseconds (default: 300ms)
   */
  async joinSOS(sosId: string, leaveExisting: boolean = false, debounceMs: number = 300): Promise<void> {
    // Clear existing debounce timeout for this sosId
    const existingTimeout = this.joinSOSTimeouts.get(sosId);
    if (existingTimeout) {
      clearTimeout(existingTimeout);
      this.joinSOSTimeouts.delete(sosId);
    }

    // If debouncing is enabled (debounceMs > 0), debounce the joinSOS call
    if (debounceMs > 0) {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(async () => {
          this.joinSOSTimeouts.delete(sosId);
          try {
            await this._joinSOSInternal(sosId, leaveExisting);
            resolve();
          } catch (error) {
            reject(error);
          }
        }, debounceMs);
        this.joinSOSTimeouts.set(sosId, timeout);
      });
    } else {
      // No debouncing, call directly
      return this._joinSOSInternal(sosId, leaveExisting);
    }
  }

  /**
   * Internal method to join SOS (without debouncing)
   */
  private async _joinSOSInternal(sosId: string, leaveExisting: boolean = false): Promise<void> {
    try {
      console.log(`📥 Joining SOS: ${sosId}${leaveExisting ? ' (leaving existing connections)' : ' (multi-room mode)'}`);

      // Check if already connected to this SOS
      if (this.activeConnections.has(sosId)) {
        const existingConnection = this.activeConnections.get(sosId);
        if (existingConnection?.connectionState === 'connected' || existingConnection?.connectionState === 'connecting') {
          console.log(`ℹ️ Already connected to SOS: ${sosId}`);
          return;
        }
        // If connection exists but is in failed/closed state, remove it and reconnect (no leave sent)
        console.log(`🔄 Reconnecting to SOS: ${sosId} (previous connection ${existingConnection?.connectionState})`);
        await this.cleanupSOS(sosId);
      }

      // Leave existing connections if requested (single-room mode) — cleanup only, no leave
      if (leaveExisting && this.activeConnections.size > 0) {
        console.log(`🔄 Cleaning up ${this.activeConnections.size} existing connection(s) for single-room mode (no leave sent)`);
        const cleanupPromises = Array.from(this.activeConnections.keys()).map(id => this.cleanupSOS(id));
        await Promise.all(cleanupPromises);
      }

      // Step 1: Ensure valid authentication before joining SOS
      // ✅ FIXED: Refresh auth session before joining
      await refreshAdminSession();
      
      // Wait a moment for token to update
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Step 2: Call orchestrator to join SOS
      const joinResponse = await orchestratorAPI.joinSOS({
        sos_id: sosId,
        user_id: this.adminId,
        role: 'admin',
        is_producer: false, // Admin is always a consumer
      });

      if (!joinResponse.success || !joinResponse.data) {
        throw new Error(joinResponse.error || 'Failed to join SOS');
      }

      // ✅ FIX #1 - CRITICAL: Use sos_id directly as MediaSoup roomId
      // DO NOT use orchestrator response roomId - it's wrong!
      // ❌ WRONG: const roomId = orchestratorResponse.roomId;
      // ❌ WRONG: const roomId = `sos_${sosId}_${timestamp}`;
      // ✅ CORRECT: const roomId = sos_id;
      // The MediaSoup room ID MUST equal the SOS ID (roomId === sos_id)
      const roomId = sosId; // roomId === sos_id (CORE RULE - NO GUESSWORK)
      
      // Signaling URL is hardcoded - do NOT use orchestrator response
      const signalingUrl = 'ws://34.100.155.72:3000';
      
      console.log('✅ Joined SOS via orchestrator');
      console.log(`Room ID: ${roomId}`);
      console.log(`Signaling URL: ${signalingUrl}`);
      
      // Log turnConfig if available
      if (joinResponse.data.turnConfig) {
        console.log('📡 TURN Config:', joinResponse.data.turnConfig);
      }

      // Step 2: Create connection object
      const connection: MediaSoupConnection = {
        sosId,
        roomId: roomId,
        videoElement: null,
        audioElement: null,
        videoTrack: null,
        audioTrack: null,
        connectionState: 'connecting',
        joinedAt: new Date(),
        signalingEndpoint: signalingUrl,
        reconnectAttempts: 0,
        isReconnecting: false,
        streamStatus: {
          hasVideo: false,
          hasAudio: false,
          videoReceiving: false,
          audioReceiving: false,
        },
        waitingForStream: false,
      };

      // Store connection
      this.activeConnections.set(sosId, connection);

      // Step 3: Create MediaSoup client and connect to SFU (single client per sosId — no duplicates)
      if (this.clients.has(sosId)) {
        console.warn(`⚠️ Client already exists for SOS ${sosId}, cleaning up first`);
        await this.cleanupSOS(sosId);
      }
      const client = new MediaSoupAdminClient({
        signalingEndpoint: signalingUrl,
        roomId: roomId,
        userId: this.adminId,
        onTrack: (track: MediaTrack) => {
          console.log(`📹 Received ${track.kind} track for SOS ${sosId}:`, track);
          this.handleTrack(sosId, track);
          
          // Update stream status
          const conn = this.activeConnections.get(sosId);
          if (conn && conn.streamStatus) {
            if (track.kind === 'video') {
              conn.streamStatus.hasVideo = true;
              conn.streamStatus.videoReceiving = track.track.readyState === 'live';
              conn.streamStatus.videoTrackState = track.track.readyState;
            } else if (track.kind === 'audio') {
              conn.streamStatus.hasAudio = true;
              conn.streamStatus.audioReceiving = track.track.readyState === 'live';
              conn.streamStatus.audioTrackState = track.track.readyState;
            }
            conn.waitingForStream = false; // Stream received, no longer waiting
            conn.waitingForStreamSince = undefined;
            this.activeConnections.set(sosId, conn);
          }
        },
        onConnectionStateChange: (state: string) => {
          console.log(`📡 Connection state for SOS ${sosId}: ${state}`);
          const conn = this.activeConnections.get(sosId);
          if (conn) {
            const prevState = conn.connectionState;
            conn.connectionState = state;
            
            // Track reconnecting state
            if (state === 'connecting' && prevState === 'connected') {
              conn.isReconnecting = true;
            } else if (state === 'connected') {
              conn.isReconnecting = false;
              conn.reconnectAttempts = 0; // Reset on successful connection
              this.reconnectAttempts.set(sosId, 0);
            }
            
            this.activeConnections.set(sosId, conn);
          }

          // Handle reconnection on failure
          if (state === 'failed' || state === 'closed') {
            this.handleConnectionFailure(sosId);
          }
        },
        onNoProducers: () => {
          // No producers available in room - set waiting state
          console.log(`⏳ No producers found for SOS ${sosId}. Waiting for user to start streaming...`);
          const conn = this.activeConnections.get(sosId);
          if (conn) {
            conn.waitingForStream = true;
            conn.waitingForStreamSince = new Date();
            if (!conn.streamStatus) {
              conn.streamStatus = {
                hasVideo: false,
                hasAudio: false,
                videoReceiving: false,
                audioReceiving: false,
              };
            }
            this.activeConnections.set(sosId, conn);
          }
        },
        onProducersAvailable: (count: number) => {
          console.log(`✅ Found ${count} producer(s) for SOS ${sosId}`);
          const conn = this.activeConnections.get(sosId);
          if (conn) {
            conn.waitingForStream = false; // Producers found, streams should arrive soon
            conn.waitingForStreamSince = undefined;
            this.activeConnections.set(sosId, conn);
          }
        },
        onError: (error: Error) => {
          console.error(`❌ MediaSoup client error for SOS ${sosId}:`, error);
          this.handleConnectionFailure(sosId);
        },
      });

      // Store client
      this.clients.set(sosId, client);

      // Step 4: Connect to SFU
      await client.connect();

      console.log(`✅ Successfully joined SOS ${sosId} and connected to SFU`);
      this.reconnectAttempts.set(sosId, 0); // Reset reconnect attempts on success
      
      // Update connection state
      connection.connectionState = 'connected';
      this.activeConnections.set(sosId, connection);
    } catch (error) {
      console.error(`❌ Failed to join SOS ${sosId}:`, error);
      // Cleanup on failure
      this.activeConnections.delete(sosId);
      this.clients.delete(sosId);
      this.reconnectAttempts.delete(sosId);
      throw error;
    }
  }

  /**
   * Handle incoming media track (video or audio)
   */
  private handleTrack(sosId: string, track: MediaTrack): void {
    const connection = this.activeConnections.get(sosId);
    if (!connection) {
      console.warn(`⚠️ Received track for SOS ${sosId} but no active connection`);
      return;
    }

    // Initialize stream status if not exists
    if (!connection.streamStatus) {
      connection.streamStatus = {
        hasVideo: false,
        hasAudio: false,
        videoReceiving: false,
        audioReceiving: false,
      };
    }

    if (track.kind === 'video') {
      console.log(`📹 Setting up video track for SOS ${sosId}`);
      connection.videoTrack = track.track;
      
      // Update stream status
      connection.streamStatus.hasVideo = true;
      connection.streamStatus.videoReceiving = track.track.readyState === 'live';
      connection.streamStatus.videoTrackState = track.track.readyState;
      
      // Monitor track state changes
      track.track.onended = () => {
        if (connection.streamStatus) {
          connection.streamStatus.videoReceiving = false;
          connection.streamStatus.videoTrackState = 'ended';
          this.activeConnections.set(sosId, connection);
        }
      };
      
      track.track.onmute = () => {
        console.log(`🔇 Video track muted for SOS ${sosId}`);
      };
      
      track.track.onunmute = () => {
        console.log(`🔊 Video track unmuted for SOS ${sosId}`);
      };
      
      this.setupVideoElement(sosId, track.track);
      
      // If audio track already exists, combine it with video
      if (connection.videoElement?.srcObject instanceof MediaStream && 
          connection.audioTrack) {
        const stream = connection.videoElement.srcObject;
        // Remove existing audio tracks
        stream.getAudioTracks().forEach(t => stream.removeTrack(t));
        stream.addTrack(connection.audioTrack);
        console.log(`✅ Added audio track to existing video stream for SOS ${sosId}`);
      }
    } else if (track.kind === 'audio') {
      console.log(`🔊 Setting up audio track for SOS ${sosId}`);
      connection.audioTrack = track.track;
      
      // Update stream status
      connection.streamStatus.hasAudio = true;
      connection.streamStatus.audioReceiving = track.track.readyState === 'live';
      connection.streamStatus.audioTrackState = track.track.readyState;
      
      // Monitor track state changes
      track.track.onended = () => {
        if (connection.streamStatus) {
          connection.streamStatus.audioReceiving = false;
          connection.streamStatus.audioTrackState = 'ended';
          this.activeConnections.set(sosId, connection);
        }
      };
      
      track.track.onmute = () => {
        console.log(`🔇 Audio track muted for SOS ${sosId}`);
      };
      
      track.track.onunmute = () => {
        console.log(`🔊 Audio track unmuted for SOS ${sosId}`);
      };
      
      // If video element already exists with stream, add audio to it
      if (connection.videoElement?.srcObject instanceof MediaStream) {
        const stream = connection.videoElement.srcObject;
        // Remove existing audio tracks
        stream.getAudioTracks().forEach(t => stream.removeTrack(t));
        stream.addTrack(track.track);
        console.log(`✅ Added audio track to existing video stream for SOS ${sosId}`);
      } else {
        // Create separate audio element if no video yet
        this.setupAudioElement(sosId, track.track);
      }
    }
    
    // Clear waiting state if we have any track
    if (connection.waitingForStream && (connection.streamStatus.hasVideo || connection.streamStatus.hasAudio)) {
      connection.waitingForStream = false;
      connection.waitingForStreamSince = undefined;
    }
    
    // Update connection
    this.activeConnections.set(sosId, connection);
  }

  /**
   * Setup video element and attach track
   */
  private setupVideoElement(sosId: string, videoTrack: MediaStreamTrack): void {
    // Try to find existing video element
    let videoElement = document.getElementById(`video-${sosId}`) as HTMLVideoElement;

    // Also try with 'p2p-' prefix for backward compatibility
    if (!videoElement) {
      videoElement = document.getElementById(`video-p2p-${sosId}`) as HTMLVideoElement;
    }

    // Also try with 'mediasoup-' prefix
    if (!videoElement) {
      videoElement = document.getElementById(`video-mediasoup-${sosId}`) as HTMLVideoElement;
    }

    // Create video element if doesn't exist
    if (!videoElement) {
      videoElement = this.createVideoElement(sosId);
    }

    // Get or create MediaStream and combine tracks
    let stream: MediaStream;
    if (videoElement.srcObject instanceof MediaStream) {
      // Reuse existing stream and add video track
      stream = videoElement.srcObject;
      // Remove existing video tracks
      stream.getVideoTracks().forEach(track => stream.removeTrack(track));
      stream.addTrack(videoTrack);
    } else {
      // Create new stream with video track
      stream = new MediaStream([videoTrack]);
      
      // Add audio track if available
      const connection = this.activeConnections.get(sosId);
      if (connection?.audioTrack) {
        stream.addTrack(connection.audioTrack);
        console.log(`✅ Combined video and audio tracks into single stream for SOS ${sosId}`);
      }
      
      videoElement.srcObject = stream;
    }

    const connection = this.activeConnections.get(sosId);
    if (connection) {
      connection.videoElement = videoElement;
      this.activeConnections.set(sosId, connection);
    }

    // Autoplay requirement: muted = true then explicit play()
    videoElement.muted = true;
    videoElement.play().catch((error) => {
      console.error('❌ Error playing video:', error);
    });

    console.log('✅ Video element setup complete');
  }

  /**
   * Create video element
   */
  private createVideoElement(sosId: string): HTMLVideoElement {
    const videoElement = document.createElement('video');
    videoElement.id = `video-${sosId}`;
    videoElement.autoplay = true;
    videoElement.playsInline = true;
    videoElement.muted = true; // Required for autoplay; user can unmute
    videoElement.style.width = '100%';
    videoElement.style.height = '100%';
    videoElement.style.objectFit = 'cover';
    videoElement.className = 'w-full h-full object-cover';
    videoElement.setAttribute('playsinline', 'true');

    // Try to find container
    let container = document.getElementById(`webrtc-container-${sosId}`);
    if (!container) {
      container = document.getElementById(`webrtc-container-p2p-${sosId}`);
    }

    if (container) {
      container.appendChild(videoElement);
      console.log(`✅ Added video element to container for SOS: ${sosId}`);
    } else {
      // Fallback: create container
      const fallbackContainer = document.createElement('div');
      fallbackContainer.id = `webrtc-container-${sosId}`;
      fallbackContainer.className = 'w-full h-full';
      fallbackContainer.style.position = 'relative';
      fallbackContainer.appendChild(videoElement);
      document.body.appendChild(fallbackContainer);
      console.warn(`⚠️ No container found, created fallback container`);
    }

    return videoElement;
  }

  /**
   * Setup audio element and attach track
   */
  private setupAudioElement(sosId: string, audioTrack: MediaStreamTrack): void {
    let audioElement = document.getElementById(`audio-${sosId}`) as HTMLAudioElement;

    if (!audioElement) {
      audioElement = document.createElement('audio');
      audioElement.id = `audio-${sosId}`;
      audioElement.autoplay = true;
      audioElement.style.display = 'none';
      document.body.appendChild(audioElement);
    }

    // Create MediaStream and attach to audio element
    const stream = new MediaStream([audioTrack]);
    audioElement.srcObject = stream;

    const connection = this.activeConnections.get(sosId);
    if (connection) {
      connection.audioElement = audioElement;
      this.activeConnections.set(sosId, connection);
    }

    // Play audio
    audioElement.play().catch((error) => {
      console.error('❌ Error playing audio:', error);
    });

    console.log('✅ Audio element setup complete');
  }

  /**
   * Handle connection failure and attempt reconnection
   */
  private handleConnectionFailure(sosId: string): void {
    const connection = this.activeConnections.get(sosId);
    if (!connection) return;

    console.warn(`⚠️ Connection failed for SOS: ${sosId}`);

    const attempts = this.reconnectAttempts.get(sosId) || 0;

    // Check if should attempt reconnection
    if (attempts >= this.maxReconnectAttempts) {
      console.error(`❌ Max reconnect attempts reached for SOS ${sosId} (${this.maxReconnectAttempts})`);
      connection.connectionState = 'failed';
      connection.isReconnecting = false;
      connection.reconnectAttempts = attempts;
      this.activeConnections.set(sosId, connection);
      return;
    }

    // Clear existing timeout if any
    const existingTimeout = this.reconnectTimeouts.get(sosId);
    if (existingTimeout) {
      clearTimeout(existingTimeout);
    }

    // Attempt reconnection after delay
    const newAttempts = attempts + 1;
    this.reconnectAttempts.set(sosId, newAttempts);
    connection.reconnectAttempts = newAttempts;
    connection.isReconnecting = true;
    connection.connectionState = 'reconnecting';
    this.activeConnections.set(sosId, connection);
    
    const delay = Math.min(1000 * Math.pow(2, newAttempts - 1), 10000); // Exponential backoff, max 10s

    console.log(`🔄 Attempting reconnection for SOS ${sosId} (${newAttempts}/${this.maxReconnectAttempts}) in ${delay}ms...`);

    const timeout = setTimeout(async () => {
      this.reconnectTimeouts.delete(sosId);
      if (this.activeConnections.has(sosId)) {
        try {
          await this.joinSOS(sosId);
        } catch (error) {
          console.error(`❌ Reconnection failed for SOS ${sosId}:`, error);
          // Will trigger handleConnectionFailure again if still in activeConnections
        }
      }
    }, delay);
    
    this.reconnectTimeouts.set(sosId, timeout);
  }

  /**
   * Cleanup SOS connection WITHOUT sending leave to signaling server.
   * Use for: reconnect, SOS switch, component unmount, effect cleanup.
   * Does NOT call orchestratorAPI.leaveSOS — room stays open on server.
   */
  async cleanupSOS(sosId?: string): Promise<void> {
    try {
      if (!sosId) {
        const ids = Array.from(this.activeConnections.keys());
        await Promise.all(ids.map(id => this.cleanupSOS(id)));
        return;
      }

      const connection = this.activeConnections.get(sosId);
      if (!connection) return;

      const timeout = this.reconnectTimeouts.get(sosId);
      if (timeout) {
        clearTimeout(timeout);
        this.reconnectTimeouts.delete(sosId);
      }

      const client = this.clients.get(sosId);
      if (client) {
        await client.disconnect({ sendLeave: false });
        this.clients.delete(sosId);
      }

      if (connection.videoElement) {
        connection.videoElement.srcObject = null;
        connection.videoElement.pause();
      }
      if (connection.audioElement) {
        connection.audioElement.srcObject = null;
        connection.audioElement.pause();
      }

      this.activeConnections.delete(sosId);
      this.reconnectAttempts.delete(sosId);
      console.log(`🧹 Cleaned up SOS: ${sosId} (no leave sent)`);
    } catch (error) {
      console.error(`❌ Error cleaning up SOS ${sosId}:`, error);
    }
  }

  /**
   * Explicit leave: send leave to signaling server and notify orchestrator.
   * Call ONLY on: user clicks "Exit", user navigates away intentionally, admin logs out.
   * Do NOT call on: unmount, SOS switch, reconnect, state refresh.
   */
  async exitSOS(sosId?: string): Promise<void> {
    try {
      if (!sosId) {
        console.log(`🔌 Explicit leave: all connections (${this.activeConnections.size} total)`);
        const ids = Array.from(this.activeConnections.keys());
        await Promise.all(ids.map(id => this.exitSOS(id)));
        return;
      }

      const connection = this.activeConnections.get(sosId);
      if (!connection) {
        console.log(`ℹ️ No active connection for SOS: ${sosId}`);
        return;
      }

      console.log(`🔌 Explicit leave SOS: ${sosId}`);

      const timeout = this.reconnectTimeouts.get(sosId);
      if (timeout) {
        clearTimeout(timeout);
        this.reconnectTimeouts.delete(sosId);
      }

      const client = this.clients.get(sosId);
      if (client) {
        await client.disconnect({ sendLeave: true });
        this.clients.delete(sosId);
      }

      try {
        await orchestratorAPI.leaveSOS(sosId, this.adminId);
      } catch (error) {
        console.warn(`⚠️ Error notifying orchestrator of leave for SOS ${sosId}:`, error);
      }

      if (connection.videoElement) {
        connection.videoElement.srcObject = null;
        connection.videoElement.pause();
      }
      if (connection.audioElement) {
        connection.audioElement.srcObject = null;
        connection.audioElement.pause();
      }

      this.activeConnections.delete(sosId);
      this.reconnectAttempts.delete(sosId);
      console.log(`✅ Successfully left SOS: ${sosId}`);
    } catch (error) {
      console.error(`❌ Error leaving SOS ${sosId}:`, error);
    }
  }

  /**
   * Public API: explicit leave (same as exitSOS).
   * Call only when user explicitly exits the stream.
   */
  async leaveSOS(sosId?: string): Promise<void> {
    await this.exitSOS(sosId);
  }

  /**
   * Get active connection for specific SOS
   */
  getConnection(sosId?: string): MediaSoupConnection | null {
    if (!sosId) {
      // Return first connected connection if no sosId provided (backward compatibility)
      for (const connection of this.activeConnections.values()) {
        if (connection.connectionState === 'connected') {
          return connection;
        }
      }
      return null;
    }
    return this.activeConnections.get(sosId) || null;
  }

  /**
   * Get all active connections
   */
  getAllConnections(): Map<string, MediaSoupConnection> {
    return new Map(this.activeConnections);
  }

  /**
   * Get connection state for specific SOS
   */
  getConnectionState(sosId?: string): string {
    if (!sosId) {
      const connection = this.getConnection();
      return connection?.connectionState || 'disconnected';
    }
    return this.activeConnections.get(sosId)?.connectionState || 'disconnected';
  }

  /**
   * Check if connected to specific SOS (or any SOS if no sosId provided)
   */
  isConnected(sosId?: string): boolean {
    if (!sosId) {
      // Check if any connection is connected
      for (const connection of this.activeConnections.values()) {
        if (connection.connectionState === 'connected') {
          return true;
        }
      }
      return false;
    }
    const connection = this.activeConnections.get(sosId);
    return connection !== undefined && connection.connectionState === 'connected';
  }

  /**
   * Get current SOS IDs (all active)
   */
  getCurrentSOSIds(): string[] {
    return Array.from(this.activeConnections.keys());
  }

  /**
   * Get current SOS ID (first connected - backward compatibility)
   */
  getCurrentSOSId(): string | null {
    for (const [sosId, connection] of this.activeConnections) {
      if (connection.connectionState === 'connected') {
        return sosId;
      }
    }
    return null;
  }

  /**
   * Get video element for specific SOS connection
   */
  getVideoElement(sosId?: string): HTMLVideoElement | null {
    const connection = this.getConnection(sosId);
    return connection?.videoElement || null;
  }

  /**
   * Get audio element for specific SOS connection
   */
  getAudioElement(sosId?: string): HTMLAudioElement | null {
    const connection = this.getConnection(sosId);
    return connection?.audioElement || null;
  }

  /**
   * Check video status for debugging (for specific SOS or first active)
   */
  checkVideoStatus(sosId?: string): {
    connected: boolean;
    hasVideoTrack: boolean;
    hasAudioTrack: boolean;
    hasVideoElement: boolean;
    hasAudioElement: boolean;
    connectionState: string;
    videoPlaying: boolean;
    sosId: string | null;
    isReconnecting?: boolean;
    reconnectAttempts?: number;
    streamStatus?: {
      hasVideo: boolean;
      hasAudio: boolean;
      videoReceiving: boolean;
      audioReceiving: boolean;
      videoTrackState?: MediaStreamTrackState;
      audioTrackState?: MediaStreamTrackState;
    };
    waitingForStream?: boolean;
    waitingForStreamSince?: Date;
  } {
    const connection = this.getConnection(sosId);

    if (!connection) {
      return {
        connected: false,
        hasVideoTrack: false,
        hasAudioTrack: false,
        hasVideoElement: false,
        hasAudioElement: false,
        connectionState: 'disconnected',
        videoPlaying: false,
        sosId: null,
      };
    }

    return {
      connected: connection.connectionState === 'connected',
      hasVideoTrack: connection.videoTrack !== null,
      hasAudioTrack: connection.audioTrack !== null,
      hasVideoElement: connection.videoElement !== null,
      hasAudioElement: connection.audioElement !== null,
      connectionState: connection.connectionState,
      videoPlaying: connection.videoElement ? !connection.videoElement.paused : false,
      sosId: connection.sosId,
      isReconnecting: connection.isReconnecting || false,
      reconnectAttempts: connection.reconnectAttempts || this.reconnectAttempts.get(connection.sosId) || 0,
      streamStatus: connection.streamStatus,
      waitingForStream: connection.waitingForStream || false,
      waitingForStreamSince: connection.waitingForStreamSince,
    };
  }

  /**
   * Get reconnection state for specific SOS
   */
  getReconnectionState(sosId: string): {
    isReconnecting: boolean;
    reconnectAttempts: number;
    maxReconnectAttempts: number;
  } | null {
    const connection = this.activeConnections.get(sosId);
    if (!connection) return null;

    return {
      isReconnecting: connection.isReconnecting || false,
      reconnectAttempts: connection.reconnectAttempts || this.reconnectAttempts.get(sosId) || 0,
      maxReconnectAttempts: this.maxReconnectAttempts,
    };
  }

  /**
   * Get stream status for specific SOS
   */
  getStreamStatus(sosId: string): MediaSoupConnection['streamStatus'] | null {
    const connection = this.activeConnections.get(sosId);
    return connection?.streamStatus || null;
  }

  /**
   * Get consumer state for specific SOS
   */
  getConsumersState(sosId: string): Array<{
    id: string;
    producerId: string;
    kind: string;
    paused: boolean;
    trackState: MediaStreamTrackState | null;
    trackEnabled: boolean | null;
    trackMuted: boolean | null;
  }> | null {
    const client = this.clients.get(sosId);
    if (!client) return null;
    return client.getConsumersState();
  }

  /**
   * Get transport detailed state for specific SOS
   */
  getTransportDetailedState(sosId: string): {
    id: string | null;
    connectionState: string;
    direction: string;
  } | null {
    const client = this.clients.get(sosId);
    if (!client) return null;
    return client.getTransportDetailedState();
  }

  /**
   * Get network stats for specific SOS
   */
  async getNetworkStats(sosId: string): Promise<{
    consumers: Array<{
      id: string;
      kind: string;
      producerId: string;
      stats: any;
    }>;
    transport: any | null;
  } | null> {
    const client = this.clients.get(sosId);
    if (!client) return null;
    return await client.getNetworkStats();
  }

  /**
   * Get diagnostics information
   */
  getDiagnostics(): {
    isInitialized: boolean;
    activeConnectionsCount: number;
    connectionStates: Record<string, string>;
    currentSOSIds: string[];
    reconnectAttempts: Record<string, number>;
  } {
    const connectionStates: Record<string, string> = {};
    const reconnectAttempts: Record<string, number> = {};
    
    for (const [sosId, connection] of this.activeConnections) {
      connectionStates[sosId] = connection.connectionState;
      reconnectAttempts[sosId] = this.reconnectAttempts.get(sosId) || 0;
    }
    
    return {
      isInitialized: true,
      activeConnectionsCount: this.activeConnections.size,
      connectionStates,
      currentSOSIds: this.getCurrentSOSIds(),
      reconnectAttempts,
    };
  }

  /**
   * Cleanup debounce timeouts
   */
  private cleanupDebounceTimeouts(): void {
    for (const [sosId, timeout] of this.joinSOSTimeouts) {
      clearTimeout(timeout);
    }
    this.joinSOSTimeouts.clear();
  }

  /**
   * Destroy handler and cleanup all resources
   */
  async destroy(): Promise<void> {
    console.log('🧹 Destroying MediaSoup Admin Handler...');
    
    // Cleanup debounce timeouts
    this.cleanupDebounceTimeouts();

    // Leave all SOS connections
    await this.leaveSOS(); // No sosId provided = leave all

    // Clear all reconnect timeouts
    for (const timeout of this.reconnectTimeouts.values()) {
      clearTimeout(timeout);
    }
    this.reconnectTimeouts.clear();

    // Clear all maps
    this.activeConnections.clear();
    this.clients.clear();
    this.reconnectAttempts.clear();
    this.joinSOSTimeouts.clear();

    console.log('✅ MediaSoup Admin Handler destroyed');
  }
}

// LEGACY: Stub handler so callers (e.g. mediasoupStreamChecker) do not throw. No active WebRTC.
const STUB_HANDLER = {
  initialize: async () => {},
  joinSOS: async () => {},
  leaveSOS: async () => {},
  destroy: () => {},
  getConnection: () => null,
  getConnectionState: () => 'disconnected',
  getAllConnections: () => new Map(),
} as unknown as MediaSoupAdminHandler;

let mediasoupAdminHandlerInstance: MediaSoupAdminHandler | null = null;

export function getMediaSoupAdminHandler(adminId?: string): MediaSoupAdminHandler {
  // LEGACY WEBRTC / MEDIASOUP SFU — DISABLED. Return stub so callers do not throw.
  return STUB_HANDLER;
  if (!mediasoupAdminHandlerInstance) {
    if (!adminId) {
      throw new Error('Admin ID required to initialize MediaSoup Admin Handler');
    }
    mediasoupAdminHandlerInstance = new MediaSoupAdminHandler(adminId);
  }
  return mediasoupAdminHandlerInstance;
}

export function resetMediaSoupAdminHandler(): void {
  if (mediasoupAdminHandlerInstance) {
    mediasoupAdminHandlerInstance.destroy();
    mediasoupAdminHandlerInstance = null;
  }
}
