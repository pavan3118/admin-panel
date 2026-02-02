/**
 * Orchestrator API Service
 * 
 * Handles communication with the smart-function Edge Function.
 * Uses the existing Supabase orchestrator endpoint with path-based routing.
 */

import { supabase } from '@/lib/supabase';
import { ensureValidAdminAuth, getAdminAuthInfo } from '@/lib/utils/authUtils';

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

/**
 * Active session shape returned by orchestrator (source of truth).
 * POST with action get_active_sos → { success, active_sessions, count }.
 * Use sosId (full UUID) for token request; use roomId (sos_<uuid>) for ZEGO join.
 */
export interface OrchestratorActiveSession {
  sosId: string;
  userId: string;
  roomId: string;
  mediasoupRoomId?: string;
  status: 'ACTIVE' | 'ENDED';
  createdAt: string;
  lastHeartbeat: string;
  producerUserId: string | null;
  consumers: string[];
}

export class OrchestratorAPIService {
  private config: OrchestratorConfig;
  private readonly ORCHESTRATOR_ENDPOINT = 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/smart-function';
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
   * Get headers for API requests.
   * When VITE_ORCHESTRATOR_AUTH_TOKEN is set, use it (backend expects this when ORCHESTRATOR_AUTH_TOKEN secret is set).
   * Otherwise use Supabase user session token. 401 = auth rejected — set env or leave backend secret unset.
   */
  private async getHeaders(): Promise<HeadersInit> {
    const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
    const orchestratorAuthToken = (env as any).VITE_ORCHESTRATOR_AUTH_TOKEN?.trim?.();

    let authToken: string;

    if (orchestratorAuthToken) {
      authToken = orchestratorAuthToken;
      console.log('🔑 Using VITE_ORCHESTRATOR_AUTH_TOKEN for orchestrator request');
    } else {
      try {
        const { getValidToken } = await import('@/lib/utils/authUtils');
        authToken = await getValidToken();
        console.log('🔑 Using Supabase session token for orchestrator request');
      } catch (error) {
        console.error('❌ Error getting valid token:', error);
        authToken = this.config.apiKey || this.AUTH_TOKEN;
        console.warn('⚠️ Falling back to anon key');
      }
    }

    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${authToken}`,
    };

    return headers;
  }

  /**
   * Make request to smart-function Edge Function
   * ✅ UPDATED: Now ensures valid auth before making request
   * ✅ FIXED: Don't redirect if already on protected route (prevents redirect loops)
   */
  private async makeRequest(path: string, data: any = {}): Promise<any> {
    const requestId = Date.now();
    try {
      // ✅ Ensure valid authentication before making request
      // Pass false for shouldRedirect to prevent redirect loops when clicking stream links
      const isValidAuth = await ensureValidAdminAuth(false);
      if (!isValidAuth) {
        // Try to refresh session one more time before failing
        const { refreshAdminSession } = await import('@/lib/utils/authUtils');
        const refreshed = await refreshAdminSession();
        if (!refreshed) {
          throw new Error('Authentication failed - please log in again');
        }
      }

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
      
      // ✅ Get headers with user session token
      const headers = await this.getHeaders();
      
      // ✅ Log auth token info for debugging
      const authHeader = headers['Authorization'] as string;
      if (authHeader) {
        const token = authHeader.replace('Bearer ', '');
        console.log(`🔑 [${requestId}] Auth token present:`, !!token);
        console.log(`🔑 [${requestId}] Auth token length:`, token.length);
        try {
          const tokenPayload = JSON.parse(atob(token.split('.')[1]));
          console.log(`🔑 [${requestId}] Token expires at:`, new Date(tokenPayload.exp * 1000).toISOString());
        } catch (e) {
          // Ignore decode errors
        }
      }
      
      const response = await fetch(this.ORCHESTRATOR_ENDPOINT, {
        method: 'POST',
        mode: 'cors', // Enable CORS
        credentials: 'omit', // Don't send credentials for CORS
        headers,
        body: JSON.stringify(requestBody),
      });

      const duration = Date.now() - startTime;
      console.log(`⏱️  [${requestId}] Response received in ${duration}ms, status: ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`❌ [${requestId}] Orchestrator error: HTTP ${response.status}`, errorText);

        // Handle 401
        if (response.status === 401) {
          console.error('❌ Authentication failed (401) - token may be expired or invalid');
          const error = new Error(`Authentication failed (401): ${errorText || 'Please login again'}`);
          (error as any).statusCode = 401;
          throw error;
        }

        // Handle 403 "SOS is cancelled or ended" — no token for inactive SOS
        if (response.status === 403 && /SOS is cancelled or ended|cancelled or ended/i.test(errorText)) {
          const error = new Error('This SOS is no longer active (cancelled or ended).');
          (error as any).statusCode = 403;
          (error as any).code = 'SOS_ENDED_OR_CANCELLED';
          throw error;
        }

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
   * ✅ UPDATED: Now ensures valid auth before making request
   */
  private async makeGetRequest(action: string): Promise<any> {
    const requestId = Date.now();
    try {
      // ✅ Ensure valid authentication before making request
      const isValidAuth = await ensureValidAdminAuth();
      if (!isValidAuth) {
        throw new Error('Authentication failed - please log in again');
      }

      console.log(`🚀 [${requestId}] Orchestrator GET request: action=${action}`);
      console.log(`🔗 [${requestId}] Endpoint: ${this.ORCHESTRATOR_ENDPOINT}`);

      const startTime = Date.now();
      const url = `${this.ORCHESTRATOR_ENDPOINT}?action=${encodeURIComponent(action)}`;
      
      // ✅ Get headers with user session token
      const headers = await this.getHeaders();
      
      const response = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        headers,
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
   * Get active SOS sessions from orchestrator (source of truth).
   * Contract: POST smart-function with action get_active_sos → { success, active_sessions, count }.
   * Each session: sosId (36-char UUID), roomId (sos_<uuid>). Use sosId for token; roomId for ZEGO join.
   * Returns sessions normalized to snake_case (sos_id, room_id) for compatibility with existing dashboard.
   */
  async getActiveSessionsFromOrchestrator(): Promise<SOSSession[]> {
    try {
      const result = await this.makeRequest('get_active_sos', {});
      const list = result?.active_sessions ?? result?.data?.active_sessions ?? (Array.isArray(result?.data) ? result.data : []);
      if (!Array.isArray(list)) {
        console.warn('⚠️ Orchestrator get_active_sos: active_sessions not an array', result);
        return [];
      }
      const sessions: SOSSession[] = list.map((s: OrchestratorActiveSession | Record<string, unknown>) => {
        const sosId = (s as OrchestratorActiveSession).sosId ?? (s as Record<string, unknown>).sos_id as string;
        const roomId = (s as OrchestratorActiveSession).roomId ?? (s as Record<string, unknown>).room_id as string;
        const userId = (s as OrchestratorActiveSession).userId ?? (s as Record<string, unknown>).user_id as string;
        const status = ((s as OrchestratorActiveSession).status ?? (s as Record<string, unknown>).status as string) || 'ACTIVE';
        const createdAt = (s as OrchestratorActiveSession).createdAt ?? (s as Record<string, unknown>).created_at as string;
        const lastHeartbeat = (s as OrchestratorActiveSession).lastHeartbeat ?? (s as Record<string, unknown>).last_heartbeat as string;
        return {
          sos_id: sosId,
          user_id: userId,
          room_id: roomId,
          status: status as 'ACTIVE' | 'ENDED',
          created_at: createdAt ?? new Date().toISOString(),
          activated_at: createdAt ?? new Date().toISOString(),
          last_heartbeat: lastHeartbeat ?? new Date().toISOString(),
        };
      });
      console.log(`✅ [Orchestrator] Active sessions (source of truth): ${sessions.length}`);
      return sessions;
    } catch (error) {
      console.warn('⚠️ Orchestrator get_active_sos failed, will fall back to DB:', error);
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
      // Select without users join to avoid RLS "infinite recursion in policy for relation users"
      const { data, error } = await supabase
        .from('sos_sessions')
        .select('sos_id, user_id, room_id, status, created_at, activated_at, last_heartbeat')
        .eq('status', 'ACTIVE')
        .order('created_at', { ascending: false });

      if (error) {
        // RLS recursion error - try fallback without status filter
        if (error.code === '42P17' || error.message?.includes('infinite recursion')) {
          console.warn('⚠️ RLS recursion detected with ACTIVE filter - trying fallback without status filter...');
          const fallbackResult = await supabase
            .from('sos_sessions')
            .select('sos_id, user_id, room_id, status, created_at, activated_at, last_heartbeat')
            .order('created_at', { ascending: false })
            .limit(100);
          
          if (fallbackResult.error) {
            console.warn('⚠️ Fallback query also failed - returning empty array. Fix RLS policies in Supabase.');
            return [];
          }
          
          // Filter to ACTIVE in memory
          const activeSessions = (fallbackResult.data || []).filter((s: any) => s.status === 'ACTIVE');
          console.log(`✅ Fallback query succeeded: ${activeSessions.length} ACTIVE sessions found`);
          return activeSessions.map((item: any) => ({ ...item, users: undefined })) as SOSSession[];
        }
        console.error('❌ Error fetching active SOS sessions:', error);
        throw error;
      }

      return (data || []).map((item: any) => ({ ...item, users: undefined })) as SOSSession[];
    } catch (error: any) {
      // Graceful degradation: return empty array on RLS errors
      if (error?.code === '42P17' || error?.message?.includes('infinite recursion')) {
        console.warn('⚠️ RLS recursion detected - returning empty array. Fix RLS policies in Supabase.');
        return [];
      }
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
      // Select without users join to avoid RLS "infinite recursion in policy for relation users"
      const selectCols = 'sos_id, user_id, room_id, status, created_at, activated_at, last_heartbeat';

      // First, try to get active session
      let { data: firstData, error } = await supabase
        .from('sos_sessions')
        .select(selectCols)
        .eq('sos_id', sosId)
        .eq('status', 'ACTIVE')
        .maybeSingle();

      let data: SOSSession | null = firstData ? { ...firstData, users: undefined } as SOSSession : null;

      // If no active session, try without status filter (in case status is different)
      if (!data && !error) {
        console.log(`ℹ️ No ACTIVE session found, trying without status filter...`);
        const result = await supabase
          .from('sos_sessions')
          .select(selectCols)
          .eq('sos_id', sosId)
          .maybeSingle();
        if (result.data) {
          data = { ...result.data, users: undefined } as SOSSession;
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
   * Normalize sosId to full 36-char UUID before sending to backend.
   * Token endpoint expects sosId = full UUID; wrong prefix strip (e.g. slice(5)) causes 404.
   * Kept here to avoid circular import from zegoAdminRTC.
   */
  private static normalizeSosIdForToken(sosId: string): string {
    const id = String(sosId).trim();
    if (id.startsWith('sos_stream_')) return id.slice(11);
    if (id.startsWith('sos_')) return id.slice(4);
    if (id.startsWith('sos-')) return id.slice(4);
    return id;
  }

  /**
   * Get ZEGOCLOUD raw token for admin viewer (Orchestrator as token provider).
   * Express SDK uses raw token in loginRoom. POST with action rtc/zego/token. Request body: { userId, role: 'admin', sosId }.
   * sosId is normalized to full UUID (sos_stream_/sos_/sos- stripped) so backend never gets truncated ID.
   * Response (edge function): { token, room_id?, roomId?, expiresAt? }. room_id/roomId = sos_<uuid>.
   * Admin app must use response.room_id or response.roomId when calling ZEGO joinRoom — not sos-<uuid>.
   */
  async getZegoToken(sosId: string, userId: string): Promise<{ token: string; roomId?: string }> {
    try {
      const normalizedSosId = OrchestratorAPIService.normalizeSosIdForToken(sosId);
      console.log(`🔑 [Orchestrator] Requesting ZEGO token (sosId=${normalizedSosId}, userId=${userId})`);
      const result = await this.makeRequest('rtc/zego/token', {
        userId,
        role: 'admin',
        sosId: normalizedSosId,
      });
      const token = result?.token ?? result?.kitToken ?? result?.data?.token;
      if (!token || typeof token !== 'string') {
        throw new Error('Orchestrator did not return a valid ZEGO token');
      }
      // Edge function returns room_id / roomId (sos_<uuid>); use this for ZEGO join
      const roomId =
        result?.room_id ?? result?.roomId ?? result?.data?.room_id ?? result?.data?.roomId;
      const roomIdStr =
        roomId != null && typeof roomId === 'string' ? roomId.trim() : undefined;
      if (result?.expiresAt != null) {
        console.log(
          `✅ [Orchestrator] ZEGO token received (sosId=${normalizedSosId}, roomId=${roomIdStr ?? 'n/a'}, expiresAt=${result.expiresAt})`
        );
      } else {
        console.log(`✅ [Orchestrator] ZEGO token received (sosId=${normalizedSosId}, roomId=${roomIdStr ?? 'n/a'})`);
      }
      return { token, roomId: roomIdStr };
    } catch (error) {
      console.error('❌ [Orchestrator] Error fetching ZEGO token:', error);
      throw error;
    }
  }

  /**
   * Join SOS session as admin
   * POST /sos/join via orchestrator-new
   * ✅ ENHANCED: Added authentication checks and debugging
   * ✅ FIXED: Always gets fresh token before joining
   */
  async joinSOS(request: JoinSOSRequest): Promise<JoinSOSResponse> {
    try {
      // ✅ FIX: Check auth state first
      const { checkAuth } = await import('@/lib/utils/authUtils');
      const authState = await checkAuth();
      
      if (!authState) {
        throw new Error('No valid authentication token - please login again');
      }
      
      // ✅ Enhanced debugging for SOS join
      console.log('🔍 Admin attempting to join SOS:', request.sos_id);
      console.log('🔍 Current user ID:', request.user_id);
      console.log('🔍 User role:', request.role);
      console.log('🔍 Auth token present:', !!authState.token);
      console.log('🔍 Auth token length:', authState.token.length);
      
      // Log the full request being sent
      const requestData = {
        action: 'sos/join',
        event: 'sos/join',
        sos_id: request.sos_id,
        user_id: request.user_id,
        role: request.role,
        is_producer: request.is_producer
      };
      console.log('📤 Full join request:', requestData);
      
      // Verify token expiration
      try {
        const tokenPayload = JSON.parse(atob(authState.token.split('.')[1]));
        console.log('🔑 Token expires at:', new Date(tokenPayload.exp * 1000).toISOString());
        console.log('🔑 Current time:', new Date().toISOString());
      } catch (e) {
        console.warn('⚠️ Could not decode token for expiration check');
      }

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
      
      // ✅ Enhanced error logging
      if (error instanceof Error) {
        console.error('❌ Error message:', error.message);
        console.error('❌ Error stack:', error.stack);
      }
      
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
  url: 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/smart-function',
  apiKey: typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY 
    ? import.meta.env.VITE_SUPABASE_ANON_KEY 
    : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTIyNTI2MzIsImV4cCI6MjA2NzgyODYzMn0.xHYXF_zuh_YpASkEfd55AtV_hjoEnh0j8RRiNaVL29k',
};

// Singleton instance
export const orchestratorAPI = new OrchestratorAPIService(DEFAULT_ORCHESTRATOR_CONFIG);
