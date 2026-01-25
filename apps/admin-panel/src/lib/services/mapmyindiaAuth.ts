/**
 * Map My India OAuth Authentication Service
 * Handles OAuth token generation for Map My India APIs
 */

import { MAPMYINDIA_CONFIG } from '@/lib/mapmyindia';

interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope?: string;
}

class MapMyIndiaAuthService {
  private static tokenCache: {
    token: string | null;
    expiresAt: number;
  } = {
    token: null,
    expiresAt: 0,
  };

  /**
   * Get OAuth access token for Map My India APIs
   * Uses ClientId and ClientSecret to obtain access token
   */
  static async getAccessToken(): Promise<string | null> {
    // Check if we have a valid cached token
    if (this.tokenCache.token && Date.now() < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }

    try {
      const clientId = MAPMYINDIA_CONFIG.clientId;
      const clientSecret = MAPMYINDIA_CONFIG.clientSecret;

      if (!clientId || !clientSecret) {
        console.warn('Map My India ClientId or ClientSecret not configured');
        return null;
      }

      // Map My India OAuth token endpoint
      const tokenUrl = 'https://outpost.mapmyindia.com/api/security/oauth/token';
      
      // Create Basic Auth header
      const credentials = btoa(`${clientId}:${clientSecret}`);
      
      const response = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Authorization': `Basic ${credentials}`,
        },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
        }),
      });

      if (!response.ok) {
        console.error('Failed to get OAuth token:', response.statusText);
        return null;
      }

      const data: TokenResponse = await response.json();
      
      if (data.access_token) {
        // Cache the token (expires in expires_in seconds, cache for slightly less)
        this.tokenCache.token = data.access_token;
        this.tokenCache.expiresAt = Date.now() + (data.expires_in - 60) * 1000; // 60 seconds buffer
        
        console.log('Map My India OAuth token obtained successfully');
        return data.access_token;
      }

      return null;
    } catch (error) {
      console.error('Error getting OAuth token:', error);
      return null;
    }
  }

  /**
   * Clear cached token (force refresh on next request)
   */
  static clearTokenCache(): void {
    this.tokenCache.token = null;
    this.tokenCache.expiresAt = 0;
  }
}

export default MapMyIndiaAuthService;
