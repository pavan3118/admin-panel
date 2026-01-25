/**
 * MapMyIndia Proxy Service
 * 
 * Client-side service that calls the Supabase Edge Function proxy
 * to avoid CORS issues when calling MapMyIndia APIs
 * 
 * ⚠️ FEATURES DISABLED (See MAPMYINDIA_FEATURES_ANALYSIS.md):
 * 1. Route alternatives - Must always be false
 * 2. Waypoints - Must always be empty array []
 * 3. Turn-by-turn directions - Fetched but NOT displayed
 * 4. Traffic incidents - NOT implemented
 */

import { supabase } from '@/lib/supabase';

// Service role key for admin panel (from supabase.ts)
const SUPABASE_SERVICE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1MjI1MjYzMiwiZXhwIjoyMDY3ODI4NjMyfQ.0qanU4VHNkQLYIWSkDw8kimy0jG0X72MkB5FXRWiRBo";
const SUPABASE_URL = "https://odkvcbnsimkhpmkllngo.supabase.co";

export class MapMyIndiaProxyService {
  private static readonly PROXY_ENDPOINT = `${SUPABASE_URL}/functions/v1/mapmyindia-proxy`;

  /**
   * Get OAuth token via proxy
   */
  static async getOAuthToken(): Promise<string> {
    try {
      // Get the session token for authorization
      // For Edge Functions, use service role key for admin panel
      const { data: { session } } = await supabase.auth.getSession();
      const authToken = session?.access_token || SUPABASE_SERVICE_KEY;

      const response = await fetch(this.PROXY_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({
          action: 'getOAuthToken'
        })
      }).catch((fetchError: any) => {
        // Catch network/CORS errors silently - these are expected if proxy is not configured
        // Don't log to avoid console spam
        if (fetchError.message?.includes('CORS') || fetchError.message?.includes('Failed to fetch')) {
          throw new Error(`CORS error: MapMyIndia proxy Edge Function needs CORS headers configured`);
        }
        throw fetchError;
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unknown error');
        // Check if it's a CORS-related error
        if (response.status === 0 || errorText.includes('CORS') || errorText.includes('Access-Control-Allow-Origin')) {
          throw new Error(`CORS error: MapMyIndia proxy Edge Function needs CORS headers configured. Status: ${response.status}`);
        }
        throw new Error(`Proxy request failed: ${response.status} - ${errorText}`);
      }

      const result = await response.json();
      if (!result.success) {
        throw new Error(result.error || 'Failed to get OAuth token');
      }

      return result.data.access_token;
    } catch (error: any) {
      // Don't log proxy errors - they're expected if proxy is not deployed
      // Error handling is done in the calling code
      throw error;
    }
  }

  /**
   * Get directions via proxy
   */
  static async getDirections(
    origin: [number, number],
    destination: [number, number],
    waypoints: [number, number][] = [], // ⚠️ DO NOT USE - Waypoints disabled per MAPMYINDIA_FEATURES_ANALYSIS.md
    options: {
      alternatives?: boolean; // ⚠️ DO NOT ENABLE - Route alternatives not needed
      geometries?: 'polyline' | 'geojson';
      overview?: 'full' | 'simplified' | 'false';
      steps?: boolean; // ⚠️ NOTE: Fetched but NOT displayed. Do not add turn-by-turn UI
      avoid?: string[];
      vehicle?: 'car' | 'bike' | 'truck';
      withTraffic?: boolean;
    } = {}
  ): Promise<any> {
    try {
      // Get the session token for authorization
      const { data: { session } } = await supabase.auth.getSession();
      const authToken = session?.access_token || SUPABASE_SERVICE_KEY;

      const response = await fetch(this.PROXY_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({
          action: 'getDirections',
          params: {
            origin,
            destination,
            waypoints,
            options
          }
        })
      }).catch((fetchError: any) => {
        // Catch network/CORS errors silently - these are expected if proxy is not configured
        // Don't log to avoid console spam
        if (fetchError.message?.includes('CORS') || fetchError.message?.includes('Failed to fetch')) {
          throw new Error(`CORS error: MapMyIndia proxy Edge Function needs CORS headers configured`);
        }
        throw fetchError;
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unknown error');
        // Check if it's a CORS-related error
        if (response.status === 0 || errorText.includes('CORS') || errorText.includes('Access-Control-Allow-Origin')) {
          throw new Error(`CORS error: MapMyIndia proxy Edge Function needs CORS headers configured. Status: ${response.status}`);
        }
        throw new Error(`Proxy request failed: ${response.status} - ${errorText}`);
      }

      const result = await response.json();
      if (!result.success) {
        throw new Error(result.error || 'Failed to get directions');
      }

      // Directions received via proxy (logging removed to reduce console noise)
      return result.data;
    } catch (error: any) {
      // Don't log proxy errors - they're expected if proxy is not deployed
      // Error handling is done in the calling code (dashboard)
      throw error;
    }
  }
}
