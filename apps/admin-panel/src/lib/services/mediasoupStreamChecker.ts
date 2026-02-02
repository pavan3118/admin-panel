/**
 * Streaming status checker for SOS events.
 * LEGACY: Previously used mediasoup handler; now uses orchestrator/session only.
 * ZEGOCLOUD rooms use RoomID = sos_<SOS_ID>; session existence can still be checked here.
 */

import { orchestratorAPI } from './orchestratorAPI';
import { getMediaSoupAdminHandler } from './mediasoupAdminHandler';
import { supabase } from '../supabase';

export interface StreamingStatus {
  sosId: string;
  isStreaming: boolean;
  hasActiveSession: boolean;
  canConnect: boolean;
  connectionState?: string;
  error?: string;
  sessionInfo?: {
    roomId?: string;
    status?: string;
    lastHeartbeat?: string;
    createdAt?: string;
  };
}

/**
 * Get the last triggered SOS event
 */
export async function getLastTriggeredSOSEvent(): Promise<any | null> {
  try {
    const { data, error } = await supabase
      .from('sos_alerts')
      .select('*')
      .order('triggered_at', { ascending: false })
      .limit(1)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return null; // No events found
      }
      throw error;
    }

    return data;
  } catch (error) {
    console.error('❌ Error fetching last SOS event:', error);
    return null;
  }
}

/**
 * Check if mediasoup streaming is active for a specific SOS event
 */
export async function checkStreamingStatus(sosId: string, adminId?: string): Promise<StreamingStatus> {
  const result: StreamingStatus = {
    sosId,
    isStreaming: false,
    hasActiveSession: false,
    canConnect: false,
  };

  try {
    // Step 1: Check if there's an active session in sos_sessions table
    const sessionInfo = await orchestratorAPI.getSOSStreamInfo(sosId);
    
    if (sessionInfo) {
      result.hasActiveSession = true;
      result.sessionInfo = {
        roomId: sessionInfo.room_id,
        status: sessionInfo.status,
        lastHeartbeat: sessionInfo.last_heartbeat,
        createdAt: sessionInfo.created_at,
      };
    }

    // Step 2: Try to join the SOS to check if we can connect
    if (adminId) {
      try {
        const joinResponse = await orchestratorAPI.joinSOS({
          sos_id: sosId,
          user_id: adminId,
          role: 'admin',
          is_producer: false,
        });

        if (joinResponse.success && joinResponse.data) {
          result.canConnect = true;
          
          // Try to get handler and check connection state
          try {
            const handler = getMediaSoupAdminHandler(adminId);
            const connection = handler.getConnection();
            const connectionState = handler.getConnectionState();
            
            if (connection && connection.sosId === sosId) {
              result.isStreaming = connectionState === 'connected' || connectionState === 'connecting';
              result.connectionState = connectionState;
            }
          } catch (handlerError) {
            // Handler might not be initialized, that's okay
            console.log('ℹ️ Handler not initialized, skipping connection check');
          }
        }
      } catch (joinError: any) {
        result.error = joinError.message || 'Failed to join SOS';
        console.error('❌ Error joining SOS:', joinError);
      }
    }

    // Determine overall streaming status
    result.isStreaming = result.hasActiveSession && result.canConnect;

  } catch (error: any) {
    console.error('❌ Error checking streaming status:', error);
    result.error = error.message || 'Unknown error';
  }

  return result;
}

/**
 * Check streaming status for the last triggered SOS event
 */
export async function checkLastTriggeredStreaming(adminId?: string): Promise<StreamingStatus | null> {
  try {
    const lastEvent = await getLastTriggeredSOSEvent();
    
    if (!lastEvent) {
      console.log('ℹ️ No SOS events found');
      return null;
    }

    console.log(`🔍 Checking streaming status for last SOS event: ${lastEvent.id}`);
    const status = await checkStreamingStatus(lastEvent.id, adminId);
    
    return status;
  } catch (error) {
    console.error('❌ Error checking last triggered streaming:', error);
    return null;
  }
}

/**
 * Get detailed streaming information
 */
export async function getStreamingDetails(sosId: string): Promise<{
  sessionExists: boolean;
  sessionInfo: any;
  participants: any[];
  canJoin: boolean;
}> {
  const details = {
    sessionExists: false,
    sessionInfo: null as any,
    participants: [] as any[],
    canJoin: false,
  };

  try {
    // Get session info
    const sessionInfo = await orchestratorAPI.getSOSStreamInfo(sosId);
    if (sessionInfo) {
      details.sessionExists = true;
      details.sessionInfo = sessionInfo;
    }

    // Get participants
    try {
      const participants = await orchestratorAPI.getSOSParticipants(sosId);
      details.participants = participants || [];
    } catch (error) {
      console.error('❌ Error fetching participants:', error);
    }

    // Check if we can join
    details.canJoin = details.sessionExists;

  } catch (error) {
    console.error('❌ Error getting streaming details:', error);
  }

  return details;
}

