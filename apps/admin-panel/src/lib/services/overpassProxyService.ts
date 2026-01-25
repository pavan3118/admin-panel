/**
 * Overpass API Proxy Service
 * 
 * Client-side service that calls the Supabase Edge Function proxy
 * to avoid CORS issues when calling Overpass API
 */

import { supabase } from '@/lib/supabase';

// Service role key for admin panel (from supabase.ts)
const SUPABASE_SERVICE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1MjI1MjYzMiwiZXhwIjoyMDY3ODI4NjMyfQ.0qanU4VHNkQLYIWSkDw8kimy0jG0X72MkB5FXRWiRBo";
const SUPABASE_URL = "https://odkvcbnsimkhpmkllngo.supabase.co";

export class OverpassProxyService {
  private static readonly PROXY_ENDPOINT = `${SUPABASE_URL}/functions/v1/overpass-proxy`;

  /**
   * Execute Overpass QL query via proxy
   */
  static async executeQuery(query: string): Promise<any> {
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
          query
        })
      }).catch((fetchError: any) => {
        // Catch network/CORS errors
        if (fetchError.message?.includes('CORS') || fetchError.message?.includes('Failed to fetch')) {
          throw new Error(`CORS error: Overpass proxy Edge Function needs CORS headers configured`);
        }
        throw fetchError;
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unknown error');
        // Check if it's a CORS-related error
        if (response.status === 0 || errorText.includes('CORS') || errorText.includes('Access-Control-Allow-Origin')) {
          throw new Error(`CORS error: Overpass proxy Edge Function needs CORS headers configured. Status: ${response.status}`);
        }
        throw new Error(`Proxy request failed: ${response.status} - ${errorText}`);
      }

      const result = await response.json();
      if (!result.success) {
        throw new Error(result.error || 'Failed to execute Overpass query');
      }

      return result.data;
    } catch (error: any) {
      // Re-throw with context
      throw error;
    }
  }
}
