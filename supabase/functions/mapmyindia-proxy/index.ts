/**
 * MapMyIndia API Proxy - Supabase Edge Function
 * 
 * This function proxies MapMyIndia API calls to avoid CORS issues.
 * It handles:
 * - OAuth token requests
 * - Route ADV API calls
 * - Other MapMyIndia API requests
 * 
 * Usage:
 * POST /functions/v1/mapmyindia-proxy
 * Body: {
 *   action: 'getDirections' | 'getOAuthToken',
 *   params: { ... }
 * }
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// CORS headers for all responses
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
};

// MapMyIndia API Configuration
const MAPMYINDIA_CONFIG = {
  apiKey: Deno.env.get('MAPMYINDIA_API_KEY') || '7b0b779a0a52676b34ba82a41664db0d',
  clientId: Deno.env.get('MAPMYINDIA_CLIENT_ID') || '96dHZVzsAusFUi8e-cpQpGcx5KNDohFfADJpH1coohKAP1XM0ij6ZDx5OgNZMhtIJnyJ7KiEl61IA4eV2BK71x7l646JrIMQ',
  clientSecret: Deno.env.get('MAPMYINDIA_CLIENT_SECRET') || 'lrFxI-iSEg_sYOgMANA_Ql-K66YYZtoQsrox6_gZu_Kz2rLvGdjGEin3qB55R1C1__WwIZF1q-RWx3Yau9e5v6SApjw2qZ-niZ_ykrnz95k=',
};

serve(async (req) => {
  // Handle CORS preflight - MUST be first and return 200
  if (req.method === 'OPTIONS') {
    console.log('✅ CORS preflight request received');
    return new Response('ok', {
      status: 200,
      headers: {
        ...corsHeaders,
        'Access-Control-Max-Age': '86400', // Cache preflight for 24 hours
        'Content-Length': '2', // Explicit content length for 'ok'
      },
    });
  }

  try {
    const { action, params } = await req.json();

    console.log(`📥 MapMyIndia Proxy Request: ${action}`, params);

    let response: Response;
    let result: any;

    switch (action) {
      case 'getOAuthToken': {
        // Get OAuth token from MapMyIndia
        const tokenUrl = 'https://outpost.mapmyindia.com/api/security/oauth/token';
        const credentials = btoa(`${MAPMYINDIA_CONFIG.clientId}:${MAPMYINDIA_CONFIG.clientSecret}`);

        response = await fetch(tokenUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Authorization': `Basic ${credentials}`
          },
          body: 'grant_type=client_credentials'
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`OAuth token request failed: ${response.status} - ${errorText}`);
        }

        result = await response.json();
        console.log('✅ OAuth token obtained');
        break;
      }

      case 'getDirections': {
        const { origin, destination, waypoints = [], options = {} } = params;

        // Convert coordinates to MapMyIndia format: lng,lat
        const coordinates = [
          `${origin[1]},${origin[0]}`, // [lat, lng] → [lng, lat]
          ...waypoints.map((wp: [number, number]) => `${wp[1]},${wp[0]}`),
          `${destination[1]},${destination[0]}`
        ].join(';');

        // Build query parameters
        const queryParams = new URLSearchParams({
          rtype: options.vehicle === 'bike' ? '1' : options.vehicle === 'truck' ? '2' : '0',
          alternatives: options.alternatives ? 'true' : 'false',
          steps: options.steps !== false ? 'true' : 'false',
          geometries: options.geometries || 'polyline',
          overview: options.overview || 'full',
          region: 'ind'
        });

        if (options.withTraffic) {
          queryParams.append('withTraffic', 'true');
        }

        // Try OAuth first, fallback to API key
        let accessToken: string | null = null;
        try {
          const tokenResponse = await fetch('https://outpost.mapmyindia.com/api/security/oauth/token', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'Authorization': `Basic ${btoa(`${MAPMYINDIA_CONFIG.clientId}:${MAPMYINDIA_CONFIG.clientSecret}`)}`
            },
            body: 'grant_type=client_credentials'
          });

          if (tokenResponse.ok) {
            const tokenData = await tokenResponse.json();
            accessToken = tokenData.access_token;
          }
        } catch (error) {
          console.warn('⚠️ OAuth token request failed, using API key');
        }

        // Build URL
        let url: string;
        const headers: HeadersInit = {};

        if (accessToken) {
          url = `https://apis.mapmyindia.com/advancedmaps/v1/route_adv/driving/${coordinates}?${queryParams}`;
          headers['Authorization'] = `Bearer ${accessToken}`;
        } else {
          url = `https://apis.mapmyindia.com/advancedmaps/v1/${MAPMYINDIA_CONFIG.apiKey}/route_adv/driving/${coordinates}?${queryParams}`;
        }

        console.log(`🌐 Calling MapMyIndia Route ADV API: ${url.replace(MAPMYINDIA_CONFIG.apiKey, '***')}`);

        response = await fetch(url, {
          method: 'GET',
          headers: headers
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Route API failed: ${response.status} - ${errorText}`);
        }

        result = await response.json();
        console.log('✅ Route data received');
        break;
      }

      default:
        throw new Error(`Unknown action: ${action}`);
    }

    return new Response(
      JSON.stringify({
        success: true,
        data: result
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );

  } catch (error: any) {
    console.error('❌ MapMyIndia Proxy Error:', error);
    
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message || 'Unknown error',
        details: error.toString()
      }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }
});
