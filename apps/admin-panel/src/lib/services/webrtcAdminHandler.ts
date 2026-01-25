/**
 * WebRTC Admin Handler
 * Handles P2P WebRTC connections for receiving live video/audio streams from users
 * Uses Supabase Realtime for signaling via webrtc_signaling table
 */

import { supabase } from '@/lib/supabase';
import { RealtimeChannel } from '@supabase/supabase-js';

export interface WebRTCConnection {
  peerConnection: RTCPeerConnection;
  sosId: string;
  videoElement: HTMLVideoElement | null;
  audioElement: HTMLAudioElement | null;
  connectionState: string;
}

export class WebRTCAdminHandler {
  private activeConnections: Map<string, WebRTCConnection> = new Map();
  private processedOffers: Set<string> = new Set();
  private offerChannel: RealtimeChannel | null = null;
  private iceChannel: RealtimeChannel | null = null;
  private sosStatusChannel: RealtimeChannel | null = null;
  // Queue for ICE candidates that arrive before connection is ready
  private pendingIceCandidates: Map<string, RTCIceCandidate[]> = new Map();
  // Polling interval for fallback offer checking
  private offerPollingInterval: NodeJS.Timeout | null = null;

  /**
   * Initialize WebRTC handler and start listening for offers
   */
  async initialize(): Promise<void> {
    console.log('🔧 Initializing WebRTC Admin Handler...');

    // Listen for SDP offers from users
    this.offerChannel = supabase
      .channel('webrtc_offers_admin')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'webrtc_signaling',
          filter: 'sender_role=eq.user AND message_type=eq.offer'
        },
        (payload) => {
          console.log('📥 Received SDP offer:', payload.new);
          this.handleOffer(payload.new);
        }
      )
      .subscribe((status, err) => {
        if (err) {
          console.error('❌ Offer channel subscription error:', err);
        } else if (status === 'SUBSCRIBED') {
          console.log('✅ Offer channel subscription active - listening for WebRTC offers');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ Offer channel subscription failed');
        } else {
          console.log('📡 Offer channel subscription status:', status);
        }
      });

    // Listen for ICE candidates from users
    this.iceChannel = supabase
      .channel('webrtc_ice_admin')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'webrtc_signaling',
          filter: 'sender_role=eq.user AND message_type=eq.ice'
        },
        (payload) => {
          console.log('🧊 Received ICE candidate from user:', payload.new);
          this.handleUserICECandidate(payload.new);
        }
      )
      .subscribe((status, err) => {
        if (err) {
          console.error('❌ ICE channel subscription error:', err);
        } else if (status === 'SUBSCRIBED') {
          console.log('✅ ICE channel subscription active - listening for ICE candidates');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ ICE channel subscription failed');
        } else {
          console.log('📡 ICE channel subscription status:', status);
        }
      });

    // Listen for SOS status changes to cleanup connections
    // Try both table names (sos_alerts and sos_events)
    this.sosStatusChannel = supabase
      .channel('sos_status_changes_admin')
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'sos_alerts',
          filter: 'status=in.(resolved,cancelled)'
        },
        (payload) => {
          const sosId = payload.new.id;
          console.log(`🛑 SOS ${sosId} ended (sos_alerts), cleaning up WebRTC connection`);
          this.cleanup(sosId);
        }
      )
      .subscribe((status, err) => {
        if (err) {
          console.error('❌ SOS status channel subscription error:', err);
        } else if (status === 'SUBSCRIBED') {
          console.log('✅ SOS status channel subscription active');
        }
      });

    // Start polling fallback to check for missed offers (in case subscription fails)
    this.startOfferPolling();

    // Setup unload handler to cleanup on page unload
    this.setupUnloadHandler();

    console.log('✅ WebRTC Admin Handler initialized');
  }

  /**
   * Setup unload handler to cleanup on page unload (prevents Realtime channel leaks)
   */
  private setupUnloadHandler(): void {
    window.addEventListener('beforeunload', () => {
      console.log('🔄 Page unloading, cleaning up WebRTC handler...');
      this.destroy();
    });
  }

  /**
   * Cleanup old processed offers to prevent infinite growth
   */
  private cleanupOldProcessedOffers(): void {
    // Keep only last 100 processed offers
    if (this.processedOffers.size > 100) {
      const offers = Array.from(this.processedOffers);
      const toKeep = offers.slice(-100);
      this.processedOffers = new Set(toKeep);
      console.log(`🧹 Cleaned up processed offers: kept last 100, removed ${offers.length - 100} old entries`);
    }
  }

  /**
   * Handle SDP offer from user
   */
  private async handleOffer(message: any): Promise<void> {
    const { id, sos_id, payload } = message;

    // Skip if already processed
    if (this.processedOffers.has(id)) {
      console.log(`⏭️ Offer ${id} already processed, skipping`);
      return;
    }

    this.processedOffers.add(id);
    this.cleanupOldProcessedOffers(); // Prevent infinite growth

    console.log(`📥 Processing SDP offer for SOS: ${sos_id}`);
    console.log('Offer payload:', payload);

    // Extract SDP from payload
    const offerSDP = payload.sdp;
    if (!offerSDP) {
      console.error('❌ No SDP found in offer payload');
      return;
    }

    try {
      await this.createConnectionAndAnswer(sos_id, offerSDP);
    } catch (error) {
      console.error(`❌ Error handling offer for SOS ${sos_id}:`, error);
      this.processedOffers.delete(id); // Allow retry
    }
  }

  /**
   * Create WebRTC peer connection and send answer
   */
  private async createConnectionAndAnswer(sosId: string, offerSDP: string): Promise<void> {
    try {
      console.log(`🔗 Creating peer connection for SOS: ${sosId}`);

      // Create RTCPeerConnection with STUN + TURN servers
      const peerConnection = new RTCPeerConnection({
        iceServers: [
          // STUN servers (for NAT discovery)
          {
            urls: [
              'stun:stun.l.google.com:19302',
              'stun:stun1.l.google.com:19302',
              'stun:stun2.l.google.com:19302',
            ]
          },
          // Free TURN servers (for traffic relay when direct connection fails)
          {
            urls: [
              'turn:a.relay.metered.ca:80',
              'turn:a.relay.metered.ca:80?transport=tcp',
              'turn:a.relay.metered.ca:443',
              'turn:a.relay.metered.ca:443?transport=tcp',
            ],
            username: 'openrelayproject',
            credential: 'openrelayproject',
          },
          // Alternative TURN server
          {
            urls: [
              'turn:openrelay.metered.ca:80',
              'turn:openrelay.metered.ca:443',
            ],
            username: 'openrelayproject',
            credential: 'openrelayproject',
          },
        ],
        iceCandidatePoolSize: 10 // Improve ICE gathering
      });

      // Add transceivers to receive audio and video tracks
      // This is CRITICAL for receiving streams from the user
      peerConnection.addTransceiver('audio', { direction: 'recvonly' });
      peerConnection.addTransceiver('video', { direction: 'recvonly' });
      console.log('✅ Added audio and video transceivers (recvonly)');

      // Store connection
      const connection: WebRTCConnection = {
        peerConnection,
        sosId,
        videoElement: null,
        audioElement: null,
        connectionState: 'connecting'
      };
      this.activeConnections.set(sosId, connection);

      // Handle remote stream (video/audio from user)
      peerConnection.ontrack = (event) => {
        console.log('📹 ========== ONTRACK EVENT FIRED ==========');
        console.log('📹 Received track from user!');
        console.log('📹 Track kind:', event.track.kind);
        console.log('📹 Track ID:', event.track.id);
        console.log('📹 Track label:', event.track.label);
        console.log('📹 Track state:', event.track.readyState);
        console.log('📹 Track enabled:', event.track.enabled);
        console.log('📹 Track muted:', event.track.muted);
        console.log('📹 Streams received:', event.streams.length);
        console.log('📹 SOS ID:', sosId);
        
        if (event.streams.length > 0) {
          console.log('📹 Stream details:', {
            streamId: event.streams[0].id,
            active: event.streams[0].active,
            videoTracks: event.streams[0].getVideoTracks().length,
            audioTracks: event.streams[0].getAudioTracks().length
          });
        }
        
        const remoteStream = event.streams[0] || (event.track as any).streams?.[0];
        if (!remoteStream) {
          console.error('❌ No remote stream found in track event');
          return;
        }

        console.log('📹 Remote stream tracks:', {
          video: remoteStream.getVideoTracks().length,
          audio: remoteStream.getAudioTracks().length,
          total: remoteStream.getTracks().length
        });

        // Find or create video element for this SOS
        // Try multiple container ID formats to match different dashboards
        let container = document.getElementById(`webrtc-container-${sosId}`);
        
        if (!container) {
          // Try with 'p2p-' prefix (for WebRTCPlayerDashboard)
          container = document.getElementById(`webrtc-container-p2p-${sosId}`);
          console.log(`Trying container: webrtc-container-p2p-${sosId}`, !!container);
        }
        
        if (!container) {
          // Try without any prefix
          const idWithoutPrefix = sosId.replace(/^(sos-|p2p-)/, '');
          container = document.getElementById(`webrtc-container-${idWithoutPrefix}`);
          console.log(`Trying container: webrtc-container-${idWithoutPrefix}`, !!container);
        }
        
        if (!container) {
          // Try to find video element directly and get its parent
          const existingVideo = document.getElementById(`video-${sosId}`) as HTMLVideoElement;
          if (existingVideo && existingVideo.parentElement) {
            container = existingVideo.parentElement;
            console.log(`Found container via existing video element`);
          }
        }
        
        console.log(`Container search for SOS ${sosId}: ${container ? 'FOUND' : 'NOT FOUND'}`);
      
        // Try to find existing video element with multiple ID formats
        let videoElement = document.getElementById(`video-${sosId}`) as HTMLVideoElement;
        
        if (!videoElement) {
          // Try with 'p2p-' prefix
          videoElement = document.getElementById(`video-p2p-${sosId}`) as HTMLVideoElement;
        }
        
        if (!videoElement) {
          // Try without prefix
          const idWithoutPrefix = sosId.replace(/^(sos-|p2p-)/, '');
          videoElement = document.getElementById(`video-${idWithoutPrefix}`) as HTMLVideoElement;
        }
        
        if (!videoElement) {
          // Create video element if it doesn't exist
          videoElement = document.createElement('video');
          videoElement.id = `video-${sosId}`;
          videoElement.autoplay = true;
          videoElement.playsInline = true;
          videoElement.muted = false; // Allow audio to play
          videoElement.style.width = '100%';
          videoElement.style.height = '100%';
          videoElement.style.objectFit = 'cover';
          videoElement.className = 'w-full h-full object-cover';
          videoElement.setAttribute('playsinline', 'true');
          
          // Try to find container for this SOS (from WebRTCPlayerDashboard)
          if (container) {
            container.appendChild(videoElement);
            console.log(`✅ Added video element to container for SOS: ${sosId}`);
          } else {
            // Fallback: create a container and append to body
            const fallbackContainer = document.createElement('div');
            fallbackContainer.id = `webrtc-container-${sosId}`;
            fallbackContainer.className = 'w-full h-full';
            fallbackContainer.style.position = 'relative';
            fallbackContainer.style.width = '100%';
            fallbackContainer.style.height = '100%';
            fallbackContainer.appendChild(videoElement);
            document.body.appendChild(fallbackContainer);
            console.warn(`⚠️ No container found for video-${sosId}, created fallback container`);
          }
        } else {
          console.log(`✅ Using existing video element for SOS: ${sosId}`);
        }

        // Attach stream to video element
        console.log('📹 Attaching stream to video element...');
        console.log('Video element details:', {
          id: videoElement.id,
          muted: videoElement.muted,
          autoplay: videoElement.autoplay,
          playsInline: videoElement.playsInline,
          readyState: videoElement.readyState
        });
        
        videoElement.srcObject = remoteStream;
        connection.videoElement = videoElement;
        
        console.log('✅ Stream attached to video element');
        console.log('Stream info:', {
          id: remoteStream.id,
          active: remoteStream.active,
          videoTracks: remoteStream.getVideoTracks().map(t => ({
            id: t.id,
            label: t.label,
            enabled: t.enabled,
            muted: t.muted,
            readyState: t.readyState
          })),
          audioTracks: remoteStream.getAudioTracks().map(t => ({
            id: t.id,
            label: t.label,
            enabled: t.enabled,
            muted: t.muted,
            readyState: t.readyState
          }))
        });

        // Play video with error handling
        console.log('▶️ Attempting to play video...');
        const playPromise = videoElement.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              console.log('✅ Video stream playing successfully');
              console.log('📹 Video element state:', {
                paused: videoElement.paused,
                readyState: videoElement.readyState,
                videoWidth: videoElement.videoWidth,
                videoHeight: videoElement.videoHeight,
                srcObject: !!videoElement.srcObject
              });
              connection.connectionState = 'connected';
            })
            .catch((err) => {
              console.error('❌ Error playing video:', err);
              // Try to play with muted (browser autoplay policy)
              videoElement.muted = true;
              videoElement.play().catch((mutedErr) => {
                console.error('❌ Error playing muted video:', mutedErr);
              });
            });
        }

        // Handle audio if separate track
        if (remoteStream.getAudioTracks().length > 0) {
          let audioElement = document.getElementById(`audio-${sosId}`) as HTMLAudioElement;
          if (!audioElement) {
            audioElement = document.createElement('audio');
            audioElement.id = `audio-${sosId}`;
            audioElement.autoplay = true;
            audioElement.style.display = 'none'; // Hide audio element
            document.body.appendChild(audioElement);
          }
          audioElement.srcObject = remoteStream;
          audioElement.play().catch((err) => {
            console.error('❌ Error playing audio:', err);
          });
          connection.audioElement = audioElement;
          console.log('✅ Audio element created and playing');
        } else {
          console.log('ℹ️ No audio tracks in remote stream');
        }

        // Log stream information
        console.log('✅ Video streaming setup complete for SOS:', sosId);
      };

      // Handle ICE candidates (send to user)
      peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
          console.log('🧊 Generated ICE candidate, sending to user');
          this.sendICECandidate(sosId, event.candidate);
        }
      };

      // Handle connection state changes
      peerConnection.onconnectionstatechange = () => {
        const state = peerConnection.connectionState;
        connection.connectionState = state;
        console.log(`🔗 Connection state for SOS ${sosId}: ${state}`);

        if (state === 'connected') {
          console.log(`✅ WebRTC connection established for SOS: ${sosId}`);
        } else if (state === 'failed' || state === 'disconnected') {
          console.warn(`⚠️ Connection ${state} for SOS: ${sosId}`);
        } else if (state === 'closed') {
          console.log(`🔌 Connection closed for SOS: ${sosId}`);
          this.activeConnections.delete(sosId);
        }
      };

      // Handle ICE connection state
      peerConnection.oniceconnectionstatechange = () => {
        console.log(`🧊 ICE connection state: ${peerConnection.iceConnectionState}`);
      };

      // Set remote description (the offer from user)
      await peerConnection.setRemoteDescription({
        type: 'offer',
        sdp: offerSDP
      });
      console.log('✅ Remote description set (offer) - AUTO-ACCEPTED');

      // Process any pending ICE candidates that arrived before connection was ready
      const pendingCandidates = this.pendingIceCandidates.get(sosId);
      if (pendingCandidates && pendingCandidates.length > 0) {
        console.log(`📦 Processing ${pendingCandidates.length} queued ICE candidates for SOS: ${sosId}`);
        for (const candidate of pendingCandidates) {
          try {
            await peerConnection.addIceCandidate(candidate);
            console.log('✅ Added queued ICE candidate from user');
          } catch (error) {
            console.error('❌ Error adding queued ICE candidate:', error);
          }
        }
        this.pendingIceCandidates.delete(sosId);
      }

      // Create answer
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      console.log('✅ Local description set (answer) - AUTO-CREATED');

      // Send answer to user
      console.log('📤 ========== SENDING ANSWER ==========');
      console.log('SOS ID:', sosId);
      console.log('Answer SDP length:', answer.sdp.length);
      await this.sendAnswer(sosId, answer.sdp);
      console.log('✅ ========== ANSWER SENT ==========');

    } catch (error) {
      console.error(`❌ Error creating connection for SOS ${sosId}:`, error);
      this.activeConnections.delete(sosId);
      this.pendingIceCandidates.delete(sosId); // Clear pending ICE candidates on error
      throw error;
    }
  }

  /**
   * Send SDP answer to user
   */
  private async sendAnswer(sosId: string, answerSDP: string): Promise<void> {
    try {
      console.log(`📤 Sending SDP answer for SOS: ${sosId}`);
      console.log('Answer SDP preview:', answerSDP.substring(0, 100) + '...');

      const answerData = {
        sos_id: sosId,
        sender_role: 'admin', // CRITICAL: Must be 'admin'
        message_type: 'answer', // CRITICAL: Must be 'answer'
        payload: {
          type: 'answer',
          sdp: answerSDP
        }
      };

      console.log('Inserting answer data:', JSON.stringify(answerData, null, 2));

      const { data, error } = await supabase
        .from('webrtc_signaling')
        .insert(answerData)
        .select();

      if (error) {
        console.error('❌ Failed to send SDP answer:', error);
        console.error('Error details:', JSON.stringify(error, null, 2));
        throw error;
      }

      console.log('✅ SDP answer sent successfully');
      console.log('Inserted answer data:', data);
      
      // Verify it was inserted
      const { data: verify, error: verifyError } = await supabase
        .from('webrtc_signaling')
        .select('*')
        .eq('sos_id', sosId)
        .eq('sender_role', 'admin')
        .eq('message_type', 'answer')
        .order('created_at', { ascending: false })
        .limit(1);

      if (verifyError) {
        console.warn('⚠️ Could not verify answer insertion:', verifyError);
      } else if (verify && verify.length > 0) {
        console.log('✅ Verified answer in database:', verify[0].id);
      }
    } catch (error: any) {
      console.error('❌ Error sending SDP answer:', error);
      console.error('Error type:', error.constructor.name);
      console.error('Error message:', error.message);
      throw error;
    }
  }

  /**
   * Handle ICE candidate from user
   * Automatically accepts and processes ICE candidates
   */
  private async handleUserICECandidate(message: any): Promise<void> {
    const { sos_id, payload } = message;
    const connection = this.activeConnections.get(sos_id);

    try {
      const candidate = new RTCIceCandidate({
        candidate: payload.candidate,
        sdpMid: payload.sdpMid || '0',
        sdpMLineIndex: payload.sdpMLineIndex
      });

      if (!connection) {
        // Queue candidate if connection not ready yet
        console.log(`📦 Queueing ICE candidate for SOS: ${sos_id} (connection not ready)`);
        if (!this.pendingIceCandidates.has(sos_id)) {
          this.pendingIceCandidates.set(sos_id, []);
        }
        this.pendingIceCandidates.get(sos_id)!.push(candidate);
        return;
      }

      // Connection exists, add candidate immediately
      await connection.peerConnection.addIceCandidate(candidate);
      console.log('✅ Added ICE candidate from user (auto-accepted)');
    } catch (error) {
      console.error('❌ Error adding ICE candidate:', error);
    }
  }

  /**
   * Send ICE candidate to user
   */
  private async sendICECandidate(sosId: string, candidate: RTCIceCandidate): Promise<void> {
    try {
      const { error } = await supabase
        .from('webrtc_signaling')
        .insert({
          sos_id: sosId,
          sender_role: 'admin', // CRITICAL: Must be 'admin'
          message_type: 'ice', // CRITICAL: Must be 'ice'
          payload: {
            candidate: candidate.candidate,
            sdpMid: candidate.sdpMid || '0',
            sdpMLineIndex: candidate.sdpMLineIndex
          }
        });

      if (error) {
        console.error('❌ Failed to send ICE candidate:', error);
      } else {
        console.log('✅ ICE candidate sent to user');
      }
    } catch (error) {
      console.error('❌ Error sending ICE candidate:', error);
    }
  }

  /**
   * Get active connection for a SOS event
   */
  getConnection(sosId: string): WebRTCConnection | undefined {
    return this.activeConnections.get(sosId);
  }

  /**
   * Get all active connections
   */
  getAllConnections(): Map<string, WebRTCConnection> {
    return this.activeConnections;
  }

  /**
   * Cleanup connection for a SOS event
   */
  cleanup(sosId: string): void {
    const connection = this.activeConnections.get(sosId);

    if (connection) {
      console.log(`🧹 Cleaning up WebRTC connection for SOS: ${sosId}`);

      // 1. Stop all media tracks FIRST (CRITICAL: Prevents MediaStream memory leak)
      if (connection.videoElement?.srcObject) {
        const stream = connection.videoElement.srcObject as MediaStream;
        stream.getTracks().forEach(track => {
          track.stop();
          console.log(`🛑 Stopped ${track.kind} track:`, track.id);
        });
      }

      if (connection.audioElement?.srcObject) {
        const stream = connection.audioElement.srcObject as MediaStream;
        stream.getTracks().forEach(track => {
          track.stop();
          console.log(`🛑 Stopped ${track.kind} track:`, track.id);
        });
      }

      // 2. Remove event listeners (CRITICAL: Prevents ghost callbacks)
      if (connection.peerConnection) {
        connection.peerConnection.ontrack = null;
        connection.peerConnection.onicecandidate = null;
        connection.peerConnection.onconnectionstatechange = null;
        connection.peerConnection.oniceconnectionstatechange = null;
        
        // 3. Close peer connection
        connection.peerConnection.close();
      }

      // 4. Clean up video element and remove from DOM
      if (connection.videoElement) {
        connection.videoElement.srcObject = null;
        connection.videoElement.pause();
        connection.videoElement.remove(); // Remove from DOM
      }

      // 5. Clean up audio element and remove from DOM
      if (connection.audioElement) {
        connection.audioElement.srcObject = null;
        connection.audioElement.pause();
        connection.audioElement.remove(); // Remove from DOM
      }

      // 6. Remove fallback container if it exists
      const container = document.getElementById(`webrtc-container-${sosId}`);
      if (container && container.parentElement === document.body) {
        container.remove();
      }

      // 7. Clear from maps
      this.activeConnections.delete(sosId);
      this.pendingIceCandidates.delete(sosId);
      
      console.log(`✅ Cleaned up connection for SOS: ${sosId}`);
    }
  }

  /**
   * Cleanup all connections
   */
  cleanupAll(): void {
    console.log('🧹 Cleaning up all WebRTC connections');
    this.activeConnections.forEach((connection, sosId) => {
      this.cleanup(sosId);
    });
  }

  /**
   * Start polling for offers as a fallback (in case real-time subscription fails)
   */
  private startOfferPolling(): void {
    // Clear existing interval first to prevent duplicates
    if (this.offerPollingInterval) {
      clearInterval(this.offerPollingInterval);
    }
    
    // Poll every 5 seconds for any unprocessed offers
    this.offerPollingInterval = setInterval(async () => {
      try {
        // Check for offers that haven't been processed yet
        const { data: offers, error } = await supabase
          .from('webrtc_signaling')
          .select('*')
          .eq('sender_role', 'user')
          .eq('message_type', 'offer')
          .order('created_at', { ascending: false })
          .limit(10);

        if (error) {
          // Handle missing table error gracefully
          if (error.message?.includes('does not exist') || error.code === '42P01') {
            // Table doesn't exist - stop polling and rely on real-time subscriptions only
            console.warn('⚠️ webrtc_signaling table does not exist - stopping offer polling');
            if (this.offerPollingInterval) {
              clearInterval(this.offerPollingInterval);
              this.offerPollingInterval = null;
            }
            return;
          }
          console.warn('⚠️ Error polling for offers:', error);
          return;
        }

        if (offers && offers.length > 0) {
          // Process any unprocessed offers
          for (const offer of offers) {
            if (!this.processedOffers.has(offer.id)) {
              console.log('📥 Found unprocessed offer via polling:', offer.id);
              this.handleOffer(offer);
            }
          }
        }
      } catch (error) {
        console.error('❌ Error in offer polling:', error);
      }
    }, 5000); // Poll every 5 seconds

    console.log('🔄 Started offer polling fallback (every 5 seconds)');
  }

  /**
   * Stop offer polling
   */
  private stopOfferPolling(): void {
    if (this.offerPollingInterval) {
      clearInterval(this.offerPollingInterval);
      this.offerPollingInterval = null;
      console.log('🛑 Stopped offer polling');
    }
  }

  /**
   * Unsubscribe from all channels
   */
  destroy(): void {
    console.log('🔌 Destroying WebRTC Admin Handler...');

    // CRITICAL: Stop polling FIRST before cleanup
    this.stopOfferPolling();

    // Cleanup all connections
    this.cleanupAll();

    // Unsubscribe from channels
    if (this.offerChannel) {
      supabase.removeChannel(this.offerChannel);
      this.offerChannel = null;
    }

    if (this.iceChannel) {
      supabase.removeChannel(this.iceChannel);
      this.iceChannel = null;
    }

    if (this.sosStatusChannel) {
      supabase.removeChannel(this.sosStatusChannel);
      this.sosStatusChannel = null;
    }

    // Clear processed offers
    this.processedOffers.clear();

    console.log('✅ WebRTC Admin Handler destroyed');
  }

  /**
   * Test function to verify WebRTC setup
   * Call this from browser console: webrtcAdminHandler.testSetup()
   */
  async testSetup(): Promise<{
    success: boolean;
    subscriptions: {
      offer: string;
      ice: string;
      sos: string;
    };
    database: {
      canRead: boolean;
      canWrite: boolean;
      recentOffers: number;
    };
    errors: string[];
  }> {
    const result = {
      success: true,
      subscriptions: {
        offer: 'unknown',
        ice: 'unknown',
        sos: 'unknown'
      },
      database: {
        canRead: false,
        canWrite: false,
        recentOffers: 0
      },
      errors: [] as string[]
    };

    console.log('🧪 Testing WebRTC Admin Handler Setup...');

    // Test 1: Check subscriptions
    try {
      if (this.offerChannel) {
        const state = this.offerChannel.state;
        result.subscriptions.offer = state;
        console.log(`✅ Offer channel state: ${state}`);
      } else {
        result.subscriptions.offer = 'not initialized';
        result.errors.push('Offer channel not initialized');
        result.success = false;
      }

      if (this.iceChannel) {
        const state = this.iceChannel.state;
        result.subscriptions.ice = state;
        console.log(`✅ ICE channel state: ${state}`);
      } else {
        result.subscriptions.ice = 'not initialized';
        result.errors.push('ICE channel not initialized');
        result.success = false;
      }

      if (this.sosStatusChannel) {
        const state = this.sosStatusChannel.state;
        result.subscriptions.sos = state;
        console.log(`✅ SOS status channel state: ${state}`);
      } else {
        result.subscriptions.sos = 'not initialized';
        result.errors.push('SOS status channel not initialized');
        result.success = false;
      }
    } catch (error: any) {
      result.errors.push(`Subscription check error: ${error.message}`);
      result.success = false;
    }

    // Test 2: Check database access
    try {
      // Test read access
      const { data: readTest, error: readError } = await supabase
        .from('webrtc_signaling')
        .select('id')
        .limit(1);

      if (readError) {
        result.errors.push(`Database read error: ${readError.message}`);
        result.success = false;
      } else {
        result.database.canRead = true;
        console.log('✅ Database read access: OK');
      }

      // Test write access (insert and immediately delete)
      const testId = `test-${Date.now()}`;
      const { error: writeError } = await supabase
        .from('webrtc_signaling')
        .insert({
          sos_id: testId,
          sender_role: 'admin',
          message_type: 'ice',
          payload: { candidate: 'test', sdpMid: '0', sdpMLineIndex: 0 }
        });

      if (writeError) {
        result.errors.push(`Database write error: ${writeError.message}`);
        result.success = false;
      } else {
        result.database.canWrite = true;
        console.log('✅ Database write access: OK');
        
        // Clean up test record
        await supabase
          .from('webrtc_signaling')
          .delete()
          .eq('sos_id', testId);
      }

      // Check for recent offers
      const { data: recentOffers, error: offersError } = await supabase
        .from('webrtc_signaling')
        .select('id')
        .eq('sender_role', 'user')
        .eq('message_type', 'offer')
        .gte('created_at', new Date(Date.now() - 3600000).toISOString()); // Last hour

      if (!offersError && recentOffers) {
        result.database.recentOffers = recentOffers.length;
        console.log(`✅ Found ${recentOffers.length} recent offers in last hour`);
      }
    } catch (error: any) {
      result.errors.push(`Database test error: ${error.message}`);
      result.success = false;
    }

    // Test 3: Check active connections
    console.log(`✅ Active connections: ${this.activeConnections.size}`);
    console.log(`✅ Processed offers: ${this.processedOffers.size}`);

    if (result.success) {
      console.log('✅ All WebRTC setup tests passed!');
    } else {
      console.error('❌ Some WebRTC setup tests failed:', result.errors);
    }

    return result;
  }

  /**
   * Check video streaming status for a specific SOS
   * Usage: webrtcAdminHandler.checkVideoStatus('your-sos-id')
   */
  checkVideoStatus(sosId: string): {
    found: boolean;
    connected: boolean;
    hasVideoElement: boolean;
    hasStream: boolean;
    videoPlaying: boolean;
    trackInfo?: {
      videoTracks: number;
      audioTracks: number;
      videoEnabled: boolean;
      audioEnabled: boolean;
    };
    elementInfo?: {
      id: string;
      paused: boolean;
      muted: boolean;
      readyState: number;
      videoWidth: number;
      videoHeight: number;
    };
  } {
    const connection = this.activeConnections.get(sosId);
    
    if (!connection) {
      console.log(`❌ No connection found for SOS: ${sosId}`);
      console.log('Active connections:', Array.from(this.activeConnections.keys()));
      return {
        found: false,
        connected: false,
        hasVideoElement: false,
        hasStream: false,
        videoPlaying: false
      };
    }

    const videoElement = connection.videoElement;
    const hasVideoElement = !!videoElement;
    const hasStream = !!(videoElement && videoElement.srcObject);
    
    let trackInfo;
    if (hasStream && videoElement) {
      const stream = videoElement.srcObject as MediaStream;
      const videoTracks = stream.getVideoTracks();
      const audioTracks = stream.getAudioTracks();
      
      trackInfo = {
        videoTracks: videoTracks.length,
        audioTracks: audioTracks.length,
        videoEnabled: videoTracks.length > 0 ? videoTracks[0].enabled : false,
        audioEnabled: audioTracks.length > 0 ? audioTracks[0].enabled : false
      };
      
      console.log('📊 Video Tracks:', videoTracks.map(t => ({
        id: t.id,
        label: t.label,
        enabled: t.enabled,
        muted: t.muted,
        readyState: t.readyState
      })));
      
      console.log('📊 Audio Tracks:', audioTracks.map(t => ({
        id: t.id,
        label: t.label,
        enabled: t.enabled,
        muted: t.muted,
        readyState: t.readyState
      })));
    }

    let elementInfo;
    if (videoElement) {
      elementInfo = {
        id: videoElement.id,
        paused: videoElement.paused,
        muted: videoElement.muted,
        readyState: videoElement.readyState,
        videoWidth: videoElement.videoWidth,
        videoHeight: videoElement.videoHeight
      };
      
      console.log('📊 Video Element:', elementInfo);
      console.log('📊 Video Element in DOM:', document.body.contains(videoElement));
      console.log('📊 Video Element visibility:', {
        display: videoElement.style.display,
        visibility: videoElement.style.visibility,
        opacity: videoElement.style.opacity
      });
    }

    const result = {
      found: true,
      connected: connection.connectionState === 'connected',
      hasVideoElement,
      hasStream,
      videoPlaying: hasVideoElement && videoElement ? !videoElement.paused : false,
      trackInfo,
      elementInfo
    };

    console.log('📊 Connection Status:', connection.connectionState);
    console.log('📊 Video Status Summary:', result);
    
    return result;
  }

  /**
   * List all active connections
   * Usage: webrtcAdminHandler.listConnections()
   */
  listConnections(): string[] {
    const connections = Array.from(this.activeConnections.keys());
    console.log('📊 Active WebRTC Connections:', connections);
    connections.forEach(sosId => {
      const conn = this.activeConnections.get(sosId);
      if (conn) {
        console.log(`  - ${sosId}: ${conn.connectionState}`);
      }
    });
    return connections;
  }

  /**
   * Get diagnostic information
   */
  getDiagnostics(): {
    initialized: boolean;
    activeConnections: number;
    processedOffers: number;
    pendingIceCandidates: number;
    subscriptions: {
      offer: boolean;
      ice: boolean;
      sos: boolean;
    };
  } {
    return {
      initialized: this.offerChannel !== null,
      activeConnections: this.activeConnections.size,
      processedOffers: this.processedOffers.size,
      pendingIceCandidates: Array.from(this.pendingIceCandidates.values())
        .reduce((sum, candidates) => sum + candidates.length, 0),
      subscriptions: {
        offer: this.offerChannel !== null,
        ice: this.iceChannel !== null,
        sos: this.sosStatusChannel !== null
      }
    };
  }
}

// Export singleton instance
export const webrtcAdminHandler = new WebRTCAdminHandler();
