/**
 * Orchestrator API Service
 * 
 * Handles communication with the orchestrator-new Edge Function.
 * Uses the existing Supabase orchestrator endpoint with path-based routing.
 */

import { supabase } from '@/lib/supabase';

export interface OrchestratorConfig {
  url: string;
  apiKey?: string;
}

export interface SOSSession {
  sos_id: string;
  user_id: string;
  room_id: string;
  status: 'ACTIVE' | 'ENDED';
  created_at: string;
  activated_at: string;
  last_heartbeat: string;
  users?: {
    id: string;
    full_name: string;
    phone: string;
    email: string;
  };
}

export interface JoinSOSRequest {
  sos_id: string;
  user_id: string;
  role: 'admin' | 'responder';
  is_producer: boolean;
}

export interface JoinSOSResponse {
  success: boolean;
  data?: {
    // New format (preferred)
    roomId?: string;
    signalingUrl?: string;
    turnConfig?: {
      iceServers: Array<{
        urls: string[];
        username?: string;
        credential?: string;
      }>;
    };
    // Legacy format (for backward compatibility)
    room_id?: string;
    mediasoup_room_id?: string;
    sfu_node?: string;
    sfu_node_url?: string;
    signaling_endpoint?: string;
    admin_route?: any;
  };
  error?: string;
}

export interface SOSParticipant {
  id: string;
  sos_id: string;
  user_id: string;
  role: 'PRODUCER' | 'CONSUMER';
  joined_at: string;
  left_at: string | null;
  transport_created: boolean;
  consuming: boolean;
  users?: {
    id: string;
    full_name: string;
    phone: string;
    email: string;
    role: string;
  };
}

export interface SOSEvent {
  event_id: string;
  sos_id: string;
  type: string;
  timestamp: string;
  metadata?: any;
}

export class OrchestratorAPIService {
  private config: OrchestratorConfig;
  private readonly ORCHESTRATOR_ENDPOINT = 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/orchestrator-new';
  // Use anon key from environment variable with fallback (anon keys are safe to expose in client)
  private readonly AUTH_TOKEN = typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY 
    ? import.meta.env.VITE_SUPABASE_ANON_KEY 
    : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTIyNTI2MzIsImV4cCI6MjA2NzgyODYzMn0.xHYXF_zuh_YpASkEfd55AtV_hjoEnh0j8RRiNaVL29k';

  constructor(config?: OrchestratorConfig) {
    this.config = config || {
      url: this.ORCHESTRATOR_ENDPOINT,
      apiKey: this.AUTH_TOKEN,
    };
  }

  /**
   * Get headers for API requests
   */
  private getHeaders(): HeadersInit {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.config.apiKey || this.AUTH_TOKEN}`,
    };

    return headers;
  }

  /**
   * Make request to orchestrator-new Edge Function
   */
  private async makeRequest(path: string, data: any = {}): Promise<any> {
    const requestId = Date.now();
    try {
      console.log(`🚀 [${requestId}] Orchestrator request: ${path}`, data);
      console.log(`🔗 [${requestId}] Endpoint: ${this.ORCHESTRATOR_ENDPOINT}`);

      const startTime = Date.now();
      
      // Format request body - orchestrator-new expects: { action: 'sos/join', ...data }
      // Remove leading slash from path: '/sos/join' -> 'sos/join'
      const action = path.startsWith('/') ? path.substring(1) : path;
      
      // Try both 'action' and 'event' fields (orchestrator might use either)
      // Some orchestrator implementations use 'event' instead of 'action'
      const requestBody = {
        action,
        event: action, // Also include as 'event' in case orchestrator checks for that
        ...data
      };
      
      console.log(`📤 [${requestId}] Request body:`, requestBody);
      console.log(`📤 [${requestId}] Action: ${action}`);
      
      const response = await fetch(this.ORCHESTRATOR_ENDPOINT, {
        method: 'POST',
        mode: 'cors', // Enable CORS
        credentials: 'omit', // Don't send credentials for CORS
        headers: this.getHeaders(),
        body: JSON.stringify(requestBody),
      });

      const duration = Date.now() - startTime;
      console.log(`⏱️  [${requestId}] Response received in ${duration}ms, status: ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`❌ [${requestId}] Orchestrator error: HTTP ${response.status}`, errorText);
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }

      const result = await response.json();
      console.log(`✅ [${requestId}] Orchestrator response: ${path}`, result);
      return result;
    } catch (error) {
      console.error(`❌ [${requestId}] Orchestrator error: ${path}`, error);
      
      // Check for CORS error specifically
      if (error instanceof TypeError) {
        if (error.message.includes('fetch') || error.message.includes('Failed to fetch')) {
          // Check if it's a CORS error
          const isCorsError = error.message.includes('CORS') || 
                             error.message.includes('Access-Control-Allow-Origin') ||
                             (typeof window !== 'undefined' && window.location.origin.includes('localhost'));
          
          if (isCorsError) {
            console.error(`   🚫 CORS Error: The orchestrator function needs to allow requests from ${window.location.origin}`);
            console.error(`   💡 Fix: Configure the Supabase Edge Function to include CORS headers:`);
            console.error(`      Access-Control-Allow-Origin: ${window.location.origin}`);
            console.error(`      Access-Control-Allow-Methods: POST, OPTIONS`);
            console.error(`      Access-Control-Allow-Headers: Content-Type, Authorization`);
            console.error(`   💡 Or use a proxy/server-side request instead of direct client request`);
          } else {
            console.error(`   💡 Network error - check if orchestrator-new is accessible`);
            console.error(`   💡 Endpoint: ${this.ORCHESTRATOR_ENDPOINT}`);
          }
        }
      }
      
      throw error;
    }
  }

  /**
   * Make GET request to orchestrator-new Edge Function
   * Used for actions that should be GET requests (e.g., getActiveSOS)
   */
  private async makeGetRequest(action: string): Promise<any> {
    const requestId = Date.now();
    try {
      console.log(`🚀 [${requestId}] Orchestrator GET request: action=${action}`);
      console.log(`🔗 [${requestId}] Endpoint: ${this.ORCHESTRATOR_ENDPOINT}`);

      const startTime = Date.now();
      const url = `${this.ORCHESTRATOR_ENDPOINT}?action=${encodeURIComponent(action)}`;
      
      const response = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        headers: this.getHeaders(),
      });

      const duration = Date.now() - startTime;
      console.log(`⏱️  [${requestId}] Response received in ${duration}ms, status: ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`❌ [${requestId}] Orchestrator error: HTTP ${response.status}`, errorText);
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }

      const result = await response.json();
      console.log(`✅ [${requestId}] Orchestrator response: action=${action}`, result);
      return result;
    } catch (error) {
      console.error(`❌ [${requestId}] Orchestrator GET error: action=${action}`, error);
      throw error;
    }
  }

  /**
   * Get active SOS list from orchestrator
   * GET /orchestrator-new?action=getActiveSOS
   * Returns array of SOS objects with sos_id, status, location, etc.
   */
  async getActiveSOS(): Promise<Array<{ sos_id: string; status: string; location?: { lat: number; lng: number } }>> {
    try {
      const result = await this.makeGetRequest('getActiveSOS');
      
      // Handle both direct array response and wrapped response
      if (Array.isArray(result)) {
        return result;
      } else if (result.data && Array.isArray(result.data)) {
        return result.data;
      } else if (result.success && Array.isArray(result.data)) {
        return result.data;
      }
      
      console.warn('⚠️ Unexpected response format from getActiveSOS:', result);
      return [];
    } catch (error) {
      console.error('❌ Error fetching active SOS from orchestrator:', error);
      throw error;
    }
  }

  /**
   * Get active SOS sessions from database
   * Queries sos_sessions table directly
   * @deprecated Use getActiveSOS() for orchestrator-based fetching
   */
  async getActiveSOSStreams(): Promise<SOSSession[]> {
    try {
      const { data, error } = await supabase
        .from('sos_sessions')
        .select(`
          sos_id,
          user_id,
          room_id,
          status,
          created_at,
          activated_at,
          last_heartbeat,
          users:user_id (
            id,
            full_name,
            phone,
            email
          )
        `)
        .eq('status', 'ACTIVE')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('❌ Error fetching active SOS sessions:', error);
        throw error;
      }

      // Handle Supabase join result - users can be array or object
      return (data || []).map((item: any) => ({
        ...item,
        users: Array.isArray(item.users) ? item.users[0] : item.users || undefined
      })) as SOSSession[];
    } catch (error) {
      console.error('❌ Error fetching active SOS streams:', error);
      throw error;
    }
  }

  /**
   * Get specific SOS session info
   */
  async getSOSStreamInfo(sosId: string): Promise<SOSSession | null> {
    try {
      console.log(`🔍 Querying sos_sessions table for SOS: ${sosId}`);
      
      // First, try to get active session
      let { data: firstData, error } = await supabase
        .from('sos_sessions')
        .select(`
          sos_id,
          user_id,
          room_id,
          status,
          created_at,
          activated_at,
          last_heartbeat,
          users:user_id (
            id,
            full_name,
            phone,
            email
          )
        `)
        .eq('sos_id', sosId)
        .eq('status', 'ACTIVE')
        .maybeSingle();

      // Transform first query result if it exists
      let data: SOSSession | null = null;
      if (firstData) {
        data = {
          ...firstData,
          users: Array.isArray(firstData.users) ? firstData.users[0] : firstData.users || undefined
        } as SOSSession;
      }

      // If no active session, try without status filter (in case status is different)
      if (!data && !error) {
        console.log(`ℹ️ No ACTIVE session found, trying without status filter...`);
        const result = await supabase
          .from('sos_sessions')
          .select(`
            sos_id,
            user_id,
            room_id,
            status,
            created_at,
            activated_at,
            last_heartbeat,
            users:user_id (
              id,
              full_name,
              phone,
              email
            )
          `)
          .eq('sos_id', sosId)
          .maybeSingle();
        
        // Handle the result with proper type handling
        if (result.data) {
          // Handle Supabase join result - users can be array or object
          data = {
            ...result.data,
            users: Array.isArray(result.data.users) ? result.data.users[0] : result.data.users || undefined
          } as SOSSession;
        }
        error = result.error;
      }

      if (error) {
        console.error(`❌ Error querying sos_sessions:`, error);
        if (error.code === 'PGRST116') {
          console.log(`ℹ️ No session found for SOS ${sosId} (PGRST116)`);
          return null;
        }
        throw error;
      }

      if (data) {
        console.log(`✅ Found session in sos_sessions:`, {
          sos_id: data.sos_id,
          room_id: data.room_id,
          status: data.status,
          created_at: data.created_at
        });
        
        if (!data.room_id) {
          console.warn(`⚠️ Session found but room_id is null or empty!`);
          console.warn(`   Session data:`, JSON.stringify(data, null, 2));
          console.warn(`   Check orchestrator logs for: "Format 2 success - created and activated session"`);
          console.warn(`   Expected format: "room: sos_{sosId}_{timestamp}"`);
        }
        
        // Data is already transformed to SOSSession format
        return data;
      } else {
        console.log(`ℹ️ No session found for SOS ${sosId}`);
        console.log(`💡 Orchestrator logs should show: "Format 2 success - created and activated session"`);
        console.log(`💡 Example room format: sos_fa6f1f60-7c46-4e92-906a-da7c4be5f4e0_1768206382554`);
        return null;
      }
    } catch (error) {
      console.error('❌ Error fetching SOS stream info:', error);
      throw error;
    }
  }

  /**
   * Join SOS session as admin
   * POST /sos/join via orchestrator-new
   */
  async joinSOS(request: JoinSOSRequest): Promise<JoinSOSResponse> {
    try {
      console.log(`📤 Joining SOS: ${request.sos_id}`);

      const result = await this.makeRequest('/sos/join', {
        sos_id: request.sos_id,
        user_id: request.user_id,
        role: request.role,
        is_producer: request.is_producer,
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to join SOS');
      }

      console.log('✅ Successfully joined SOS');
      return result as JoinSOSResponse;
    } catch (error) {
      console.error('❌ Error joining SOS:', error);
      throw error;
    }
  }

  /**
   * Get participants for a SOS session
   * Queries sos_participants table directly
   */
  async getSOSParticipants(sosId: string): Promise<SOSParticipant[]> {
    try {
      const { data, error } = await supabase
        .from('sos_participants')
        .select(`
          id,
          sos_id,
          user_id,
          role,
          joined_at,
          left_at,
          transport_created,
          consuming,
          users:user_id (
            id,
            full_name,
            phone,
            email,
            role
          )
        `)
        .eq('sos_id', sosId)
        .is('left_at', null) // Only active participants
        .order('joined_at', { ascending: true });

      if (error) {
        console.error('❌ Error fetching participants:', error);
        throw error;
      }

      // Handle Supabase join result - users can be array or object
      return (data || []).map((item: any) => ({
        ...item,
        users: Array.isArray(item.users) ? item.users[0] : item.users || undefined
      })) as SOSParticipant[];
    } catch (error) {
      console.error('❌ Error fetching participants:', error);
      throw error;
    }
  }

  /**
   * Get event timeline for a SOS session
   * Queries sos_events table directly
   */
  async getSOSEvents(sosId: string): Promise<SOSEvent[]> {
    try {
      const { data, error } = await supabase
        .from('sos_events')
        .select('*')
        .eq('sos_id', sosId)
        .order('timestamp', { ascending: false });

      if (error) {
        console.error('❌ Error fetching events:', error);
        throw error;
      }

      return (data || []) as SOSEvent[];
    } catch (error) {
      console.error('❌ Error fetching events:', error);
      throw error;
    }
  }

  /**
   * Leave SOS session
   * POST /sos/leave via orchestrator-new
   */
  async leaveSOS(sosId: string, userId: string): Promise<void> {
    try {
      await this.makeRequest('/sos/leave', {
        sos_id: sosId,
        user_id: userId,
      });

      console.log('✅ Successfully left SOS');
    } catch (error) {
      console.error('❌ Error leaving SOS:', error);
      throw error;
    }
  }

  /**
   * Get active sessions via orchestrator (alternative to direct DB query)
   */
  async getActiveSessionsViaOrchestrator(): Promise<SOSSession[]> {
    try {
      const result = await this.makeRequest('/sos/active', {});
      
      if (!result.success) {
        throw new Error(result.error || 'Failed to get active sessions');
      }

      return result.data || [];
    } catch (error) {
      console.error('❌ Error fetching active sessions:', error);
      throw error;
    }
  }

  /**
   * Subscribe to real-time SOS sessions updates
   */
  subscribeToSOSSessions(callback: (payload: any) => void) {
    return supabase
      .channel('sos_sessions_channel')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sos_sessions',
          filter: 'status=eq.ACTIVE',
        },
        callback
      )
      .subscribe();
  }

  /**
   * Subscribe to participants changes for a specific SOS
   */
  subscribeToParticipants(sosId: string, callback: (payload: any) => void) {
    return supabase
      .channel(`sos_participants_${sosId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sos_participants',
          filter: `sos_id=eq.${sosId}`,
        },
        callback
      )
      .subscribe();
  }

  /**
   * Subscribe to events for a specific SOS
   */
  subscribeToEvents(sosId: string, callback: (payload: any) => void) {
    return supabase
      .channel(`sos_events_${sosId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sos_events',
          filter: `sos_id=eq.${sosId}`,
        },
        callback
      )
      .subscribe();
  }

  /**
   * Update orchestrator URL
   */
  setURL(url: string): void {
    this.config.url = url;
    console.log('✅ Orchestrator URL updated:', url);
  }

  /**
   * Update API key
   */
  setAPIKey(apiKey: string): void {
    this.config.apiKey = apiKey;
    console.log('✅ Orchestrator API key updated');
  }

  /**
   * Get current config
   */
  getConfig(): OrchestratorConfig {
    return { ...this.config };
  }
}

// Default orchestrator config
export const DEFAULT_ORCHESTRATOR_CONFIG: OrchestratorConfig = {
  url: 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/orchestrator-new',
  apiKey: typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY 
    ? import.meta.env.VITE_SUPABASE_ANON_KEY 
    : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTIyNTI2MzIsImV4cCI6MjA2NzgyODYzMn0.xHYXF_zuh_YpASkEfd55AtV_hjoEnh0j8RRiNaVL29k',
};

// Singleton instance
export const orchestratorAPI = new OrchestratorAPIService(DEFAULT_ORCHESTRATOR_CONFIG);
