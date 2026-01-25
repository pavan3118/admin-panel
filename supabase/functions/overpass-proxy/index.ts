/**
 * Overpass API Proxy - Supabase Edge Function
 * 
 * This function proxies Overpass API calls to avoid CORS issues.
 * Overpass API is used for fetching OpenStreetMap POI (Points of Interest) data.
 * 
 * Usage:
 * POST /functions/v1/overpass-proxy
 * Body: {
 *   query: 'Overpass QL query string'
 * }
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

// CORS headers for all responses
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
};

// Overpass API endpoint
const OVERPASS_API_URL = 'https://overpass-api.de/api/interpreter';

serve(async (req) => {
  // Handle CORS preflight - MUST return 200 with CORS headers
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
    const { query } = await req.json();

    if (!query || typeof query !== 'string') {
      throw new Error('Query parameter is required and must be a string');
    }

    console.log(`📥 Overpass Proxy Request: Query length ${query.length} characters`);

    // Make request to Overpass API
    const response = await fetch(OVERPASS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `data=${encodeURIComponent(query)}`,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Overpass API request failed: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    console.log(`✅ Overpass API response received: ${data.elements?.length || 0} elements`);

    return new Response(
      JSON.stringify({
        success: true,
        data: data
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
    console.error('❌ Overpass Proxy Error:', error);
    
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
