/**
 * LEGACY WEBRTC / MEDIASOUP SFU — DISABLED (Replaced by ZEGOCLOUD)
 * Mediasoup Signaling Service — not used by admin panel; admin uses ZEGOCLOUD only.
 * Original: WebSocket communication with mediasoup SFU server for signaling.
 * This service manages:
 * - WebSocket connection lifecycle
 * - Sending/receiving signaling messages
 * - Connection state management
 * - Automatic reconnection
 */

export type SignalingMessage = 
  | { type: 'newConsumer'; data: any }
  | { type: 'consumerClosed'; data: any }
  | { type: 'producerClosed'; data: any }
  | { type: 'transportCreated'; data: any }
  | { type: 'transportConnected'; data: any }
  | { type: 'error'; data: { error: string } }
  | { type: 'connected'; data: any }
  | { type: 'disconnected'; data: any };

export type SignalingRequest = 
  | { type: 'joinRoom'; data: { sosEventId: string; adminId: string } }
  | { type: 'createTransport'; data: { direction: 'send' | 'recv' } }
  | { type: 'connectTransport'; data: { transportId: string; dtlsParameters: any } }
  | { type: 'createConsumer'; data: { producerId: string; rtpCapabilities: any } }
  | { type: 'resumeConsumer'; data: { consumerId: string } }
  | { type: 'produce'; data: { transportId: string; kind: 'audio' | 'video'; rtpParameters: any } }
  | { type: 'closeConsumer'; data: { consumerId: string } };

export interface SignalingCallbacks {
  onMessage?: (message: SignalingMessage) => void;
  onError?: (error: Error) => void;
  onOpen?: () => void;
  onClose?: () => void;
}

export class MediasoupSignalingService {
  private ws: WebSocket | null = null;
  private wsUrl: string;
  private callbacks: SignalingCallbacks = {};
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private isManualClose = false;
  private messageQueue: SignalingRequest[] = [];

  constructor(wsUrl?: string) {
    // Default to production signaling server, but allow override via environment variable
    // Priority: 1. Parameter, 2. VITE_MEDIASOUP_SIGNALING_URL, 3. VITE_MEDIASOUP_WS_URL, 4. Default
    this.wsUrl = wsUrl || 
                 import.meta.env.VITE_MEDIASOUP_SIGNALING_URL ||
                 import.meta.env.VITE_MEDIASOUP_WS_URL || 
                 'ws://34.100.155.72:3000';
  }

  /**
   * Connect to the signaling server
   */
  connect(callbacks?: SignalingCallbacks): Promise<void> {
    return new Promise((resolve, reject) => {
      if (callbacks) {
        this.callbacks = callbacks;
      }

      if (this.ws?.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }

      try {
        this.isManualClose = false;
        console.log('🔌 Connecting to mediasoup signaling server:', this.wsUrl);
        
        this.ws = new WebSocket(this.wsUrl);

        this.ws.onopen = () => {
          console.log('✅ Connected to mediasoup signaling server');
          this.reconnectAttempts = 0;
          this.callbacks.onOpen?.();
          
          // Send queued messages
          while (this.messageQueue.length > 0) {
            const message = this.messageQueue.shift();
            if (message) {
              this.send(message);
            }
          }
          
          resolve();
        };

        this.ws.onmessage = (event) => {
          try {
            const message: SignalingMessage = JSON.parse(event.data);
            console.log('📨 Received signaling message:', message.type);
            this.callbacks.onMessage?.(message);
          } catch (error) {
            console.error('❌ Error parsing signaling message:', error);
            this.callbacks.onError?.(error as Error);
          }
        };

        this.ws.onerror = (error) => {
          console.error('❌ WebSocket error:', error);
          const errorMessage = `WebSocket connection error: Unable to connect to ${this.wsUrl}. Please ensure the mediasoup server is running.`;
          this.callbacks.onError?.(new Error(errorMessage));
          reject(new Error(errorMessage));
        };

        this.ws.onclose = (event) => {
          console.log('🔌 WebSocket closed:', event.code, event.reason);
          this.callbacks.onClose?.();
          
          // Auto-reconnect unless manually closed
          if (!this.isManualClose && this.reconnectAttempts < this.maxReconnectAttempts) {
            this.scheduleReconnect();
          }
        };

      } catch (error) {
        console.error('❌ Error creating WebSocket:', error);
        reject(error);
      }
    });
  }

  /**
   * Disconnect from the signaling server
   */
  disconnect(): void {
    console.log('🔌 Disconnecting from mediasoup signaling server');
    this.isManualClose = true;
    
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    
    this.messageQueue = [];
  }

  /**
   * Send a signaling message to the server
   */
  send(request: SignalingRequest): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('⚠️ WebSocket not connected, queueing message:', request.type);
      this.messageQueue.push(request);
      
      // Try to reconnect if not already connected
      if (this.ws?.readyState === WebSocket.CLOSED && !this.isManualClose) {
        this.connect();
      }
      return;
    }

    try {
      const message = JSON.stringify(request);
      this.ws.send(message);
      console.log('📤 Sent signaling message:', request.type);
    } catch (error) {
      console.error('❌ Error sending signaling message:', error);
      this.callbacks.onError?.(error as Error);
    }
  }

  /**
   * Send a request and wait for a response
   */
  sendRequest<T = any>(request: SignalingRequest, timeout = 10000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        cleanup();
        reject(new Error(`Signaling request timeout: ${request.type}`));
      }, timeout);

      const cleanup = () => {
        clearTimeout(timeoutId);
        const originalCallback = this.callbacks.onMessage;
        this.callbacks.onMessage = originalCallback;
      };

      const originalCallback = this.callbacks.onMessage;
      this.callbacks.onMessage = (message) => {
        // Handle response based on request type
        if (
          (request.type === 'joinRoom' && message.type === 'connected') ||
          (request.type === 'createTransport' && message.type === 'transportCreated') ||
          (request.type === 'connectTransport' && message.type === 'transportConnected') ||
          (request.type === 'createConsumer' && message.type === 'newConsumer')
        ) {
          cleanup();
          resolve(message.data as T);
        } else if (message.type === 'error') {
          cleanup();
          reject(new Error(message.data?.error || 'Signaling error'));
        } else {
          originalCallback?.(message);
        }
      };

      this.send(request);
    });
  }

  /**
   * Get current connection state
   */
  getState(): number {
    return this.ws?.readyState ?? WebSocket.CLOSED;
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /**
   * Schedule reconnection attempt
   */
  private scheduleReconnect(): void {
    if (this.reconnectTimer) {
      return;
    }

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);
    
    console.log(`🔄 Scheduling reconnect attempt ${this.reconnectAttempts} in ${delay}ms`);
    
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch(error => {
        console.error('❌ Reconnection failed:', error);
      });
    }, delay);
  }
}
