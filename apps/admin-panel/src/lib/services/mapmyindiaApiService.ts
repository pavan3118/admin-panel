/**
 * Map My India API Service
 * Comprehensive service for all Map My India APIs:
 * - Geocoding API
 * - Reverse Geocoding API
 * - Routing API (Directions, Distance Matrix)
 * - Traffic API (included in ETA calculations)
 * 
 * ⚠️ REMOVED FEATURES (See MAPMYINDIA_FEATURES_ANALYSIS.md):
 * - Route alternatives - Not needed for emergency response
 * - Waypoints - 3-segment design is optimal
 * - Turn-by-turn directions - Steps fetched but never displayed
 * - eLoc codes - System uses GPS coordinates instead
 * - Traffic incidents - Would require UI redesign
 */

import { MAPMYINDIA_CONFIG } from '@/lib/mapmyindia';
import { MapMyIndiaProxyService } from './mapmyindiaProxyService';

export interface GeocodingResult {
  place_id: string;
  placeName: string;
  placeAddress: string;
  latitude: number;
  longitude: number;
  eLoc?: string;
  locality?: string;
  district?: string;
  state?: string;
  pincode?: string;
}

export interface RoutingResult {
  routes: Array<{
    distance: number; // in meters
    duration: number; // in seconds
    geometry: {
      coordinates: [number, number][]; // [lat, lng] format
      type: string;
    };
    legs: Array<{
      distance: number;
      duration: number;
      steps: Array<{
        distance: number;
        duration: number;
        instruction: string;
        maneuver?: string;
      }>;
    }>;
  }>;
  alternatives?: Array<{
    distance: number;
    duration: number;
    geometry: {
      coordinates: [number, number][];
    };
  }>;
}

export interface TrafficInfo {
  route: {
    distance: number;
    duration: number;
    durationInTraffic?: number;
  };
  incidents?: Array<{
    type: string;
    severity: string;
    description: string;
    location: [number, number];
  }>;
}

export interface MatrixResult {
  distances: number[][]; // in meters
  durations: number[][]; // in seconds
  destinations: Array<{
    location: [number, number]; // [lat, lng]
    name?: string;
  }>;
  sources: Array<{
    location: [number, number]; // [lat, lng]
    name?: string;
  }>;
}

export interface ETAResult {
  distance: number; // meters
  duration: number; // seconds
  durationInTraffic?: number; // seconds
  route: [number, number][]; // [lat, lng] format
  summary: string;
}

class MapMyIndiaApiService {
  private static readonly BASE_URL = MAPMYINDIA_CONFIG.baseUrl;
  private static readonly API_KEY = MAPMYINDIA_CONFIG.apiKey;
  private static readonly CLIENT_ID = MAPMYINDIA_CONFIG.clientId;
  private static readonly CLIENT_SECRET = MAPMYINDIA_CONFIG.clientSecret;
  private static readonly GEOCODING_URL = MAPMYINDIA_CONFIG.geocodingUrl;
  private static readonly ROUTING_URL = MAPMYINDIA_CONFIG.routingUrl;
  private static readonly TRAFFIC_URL = MAPMYINDIA_CONFIG.trafficUrl;
  private static readonly MATRIX_URL = MAPMYINDIA_CONFIG.matrixUrl;
  private static readonly ELOC_URL = MAPMYINDIA_CONFIG.elocUrl;
  
  // Cache for OAuth access token
  private static accessToken: string | null = null;
  private static tokenExpiry: number = 0;
  
  /**
   * Get OAuth 2.0 access token for MapMyIndia APIs
   * Skips direct API calls (CORS blocked) and uses proxy or API key fallback
   */
  private static async getAccessToken(): Promise<string> {
    // Return cached token if still valid (with 5 minute buffer)
    if (this.accessToken && Date.now() < this.tokenExpiry - 300000) {
      return this.accessToken;
    }
    
    // Skip direct API call - it will always fail due to CORS
    // Try proxy first, then fallback to API key (no error logging for expected failures)
    try {
      const proxyToken = await MapMyIndiaProxyService.getOAuthToken();
      this.accessToken = proxyToken;
      this.tokenExpiry = Date.now() + 3600 * 1000; // Default 1 hour
      // OAuth token obtained via proxy
      return this.accessToken;
    } catch (proxyError: any) {
      // Proxy failed - silently fallback to API key authentication
      // This is expected if proxy is not deployed
      this.accessToken = null;
      return '';
    }
  }

  /**
   * Geocoding API - Convert addresses to coordinates
   * Map My India Geocoding API endpoint
   */
  static async geocode(query: string, options: {
    region?: string;
    bounds?: [[number, number], [number, number]]; // [[lat1, lng1], [lat2, lng2]]
    filter?: string;
    limit?: number;
  } = {}): Promise<GeocodingResult[]> {
    const params = new URLSearchParams({
      q: query,
      itemCount: String(options.limit || 10),
    });

    // Map My India uses region for bias
    if (options.region) {
      params.append('region', options.region);
    } else {
      params.append('region', 'IND'); // Default to India
    }

    if (options.filter) {
      params.append('filter', options.filter);
    }

    const response = await fetch(
      `${this.GEOCODING_URL}/search_json?${params}&region=IND`,
      {
        headers: {
          'Authorization': `Bearer ${this.API_KEY}`,
          'Content-Type': 'application/json'
        }
      }
    );

    if (!response.ok) {
      // Try alternative endpoint format
      const altResponse = await fetch(
        `https://atlas.mapmyindia.com/api/places/search/json?query=${encodeURIComponent(query)}&region=IND&itemCount=${options.limit || 10}`,
        {
          headers: {
            'Authorization': `Bearer ${this.API_KEY}`,
          }
        }
      );
      
      if (!altResponse.ok) {
        throw new Error(`Geocoding failed: ${response.statusText}`);
      }
      
      const altData = await altResponse.json();
      return this.parseGeocodingResults(altData);
    }

    const data = await response.json();
    return this.parseGeocodingResults(data);
  }

  /**
   * Parse geocoding results from Map My India API response
   */
  private static parseGeocodingResults(data: any): GeocodingResult[] {
    // Map My India returns results in suggestedLocations or results array
    const locations = data.suggestedLocations || data.results || data.copResults || [];
    
    if (Array.isArray(locations)) {
      return locations.map((item: any) => ({
        place_id: item.placeId || item.place_id || item.eLoc || '',
        placeName: item.placeName || item.place_name || item.placeAddress || '',
        placeAddress: item.placeAddress || item.place_address || item.placeName || '',
        latitude: parseFloat(item.latitude || item.lat || 0),
        longitude: parseFloat(item.longitude || item.lng || item.lon || 0),
        eLoc: item.eLoc || item.eloc || undefined,
        locality: item.locality || undefined,
        district: item.district || undefined,
        state: item.state || undefined,
        pincode: item.pincode || undefined,
      }));
    }

    return [];
  }

  /**
   * Reverse Geocoding API - Convert coordinates to addresses
   */
  static async reverseGeocode(lat: number, lng: number, options: {
    region?: string;
  } = {}): Promise<GeocodingResult[]> {
    const params = new URLSearchParams({
      lat: String(lat),
      lng: String(lng),
    });

    const region = options.region || 'IND';
    
    const response = await fetch(
      `https://atlas.mapmyindia.com/api/places/geocode?lat=${lat}&lng=${lng}&region=${region}`,
      {
        headers: {
          'Authorization': `Bearer ${this.API_KEY}`,
        }
      }
    );

    if (!response.ok) {
      // Fallback: create result from coordinates
      return [{
        place_id: `${lat},${lng}`,
        placeName: `${lat}, ${lng}`,
        placeAddress: `${lat}, ${lng}`,
        latitude: lat,
        longitude: lng,
      }];
    }

    const data = await response.json();
    
    if (data.results && data.results.length > 0) {
      const item = data.results[0];
      return [{
        place_id: item.placeId || item.place_id || `${lat},${lng}`,
        placeName: item.formatted_address || item.placeName || `${lat}, ${lng}`,
        placeAddress: item.formatted_address || item.address || item.placeAddress || '',
        latitude: parseFloat(item.latitude || item.lat || lat),
        longitude: parseFloat(item.longitude || item.lng || item.lon || lng),
        eLoc: item.eLoc || item.eloc || undefined,
        locality: item.locality || undefined,
        district: item.district || undefined,
        state: item.state || undefined,
        pincode: item.pincode || undefined,
      }];
    }

    // Fallback: create result from coordinates
    return [{
      place_id: `${lat},${lng}`,
      placeName: `${lat}, ${lng}`,
      placeAddress: `${lat}, ${lng}`,
      latitude: lat,
      longitude: lng,
    }];
  }

  /**
   * Routing API - Get directions between points
   * Map My India Routing API
   */
  static async getDirections(
    origin: [number, number], // [lat, lng]
    destination: [number, number], // [lat, lng]
    waypoints: [number, number][] = [],
    options: {
      alternatives?: boolean;
      geometries?: 'polyline' | 'geojson';
      overview?: 'full' | 'simplified' | 'false';
      steps?: boolean;
      avoid?: string[];
      vehicle?: 'car' | 'bike' | 'truck';
      withTraffic?: boolean;
    } = {}
  ): Promise<RoutingResult> {
    // Map My India Route ADV API format: lng1,lat1;lng2,lat2;...
    // Note: MapMyIndia uses longitude,latitude (lng,lat) format in URL path
    const coordinates = [
      `${origin[1]},${origin[0]}`, // Convert [lat, lng] to [lng, lat] for API
      ...waypoints.map(wp => `${wp[1]},${wp[0]}`), // Convert waypoints too
      `${destination[1]},${destination[0]}` // Convert destination
    ].join(';');

    // Build query parameters
    const params = new URLSearchParams({
      rtype: options.vehicle === 'bike' ? '1' : options.vehicle === 'truck' ? '2' : '0',
      alternatives: options.alternatives ? 'true' : 'false',
      steps: options.steps !== false ? 'true' : 'false',
      geometries: options.geometries || 'polyline',
      overview: options.overview || 'full',
      region: 'ind' // India region
    });

    if (options.withTraffic) {
      params.append('withTraffic', 'true');
    }

    // Try OAuth authentication first, fallback to API key in URL
    let accessToken: string | null = null;
    try {
      accessToken = await this.getAccessToken();
    } catch (error) {
      // OAuth token not available, using API key in URL
    }

    // Build URL: Map My India routing endpoint
    // Use OAuth token if available, otherwise use API key in URL (legacy method)
    let url: string;
    const headers: HeadersInit = {};
    
    // MapMyIndia Route ADV API format: /route_adv/driving/{coordinates}?params
    // Coordinates go in URL path, not query params
    if (accessToken) {
      // New method: Use OAuth token in Authorization header
      url = `https://apis.mapmyindia.com/advancedmaps/v1/route_adv/driving/${coordinates}?${params}`;
      headers['Authorization'] = `Bearer ${accessToken}`;
      // Using OAuth authentication for Route ADV API
    } else {
      // Legacy method: API key in URL path (before route_adv)
      url = `https://apis.mapmyindia.com/advancedmaps/v1/${this.API_KEY}/route_adv/driving/${coordinates}?${params}`;
      // Using API key in URL (legacy method)
    }
    
    // MapMyIndia Route ADV API Request (logging removed to reduce console noise)
    
    let response: Response;
    
    // Always use proxy service to avoid CORS issues
    // Direct calls to MapMyIndia API will always fail due to CORS policy
    try {
      const proxyResult = await MapMyIndiaProxyService.getDirections(
        origin,
        destination,
        waypoints,
        options
      );
      
      // Process proxy result the same way as direct API result
      return this.processRoutingResponse(proxyResult);
    } catch (proxyError: any) {
      // Proxy failed - check if it's a CORS error
      const isCorsError = proxyError.message?.includes('CORS') || 
                         proxyError.message?.includes('Access-Control-Allow-Origin') ||
                         proxyError.message?.includes('blocked by CORS policy');
      
      if (isCorsError) {
        // CORS error means the Edge Function needs CORS headers configured
        // Don't log to avoid console spam - dashboard handles errors gracefully
        throw new Error('MapMyIndia proxy service CORS error: Edge Function needs CORS headers configured');
      }
      
      // Other proxy errors - don't try direct call (will also fail with CORS)
      // Just throw the error - dashboard will handle it gracefully
      throw new Error(`Route calculation failed: ${proxyError.message || 'Proxy service unavailable'}`);
    }
  }

  /**
   * Process routing response (used by both direct and proxy calls)
   */
  private static processRoutingResponse(data: any): RoutingResult {

    // Helper function to decode polyline string to coordinates
    const decodePolyline = (encoded: string): [number, number][] => {
      const poly: [number, number][] = [];
      let index = 0, len = encoded.length;
      let lat = 0, lng = 0;

      while (index < len) {
        let shift = 0, result = 0;

        do {
          let b = encoded.charCodeAt(index++) - 63;
          result |= (b & 0x1f) << shift;
          shift += 5;
        } while (result >= 0x20);

        let dlat = ((result & 1) ? ~(result >> 1) : (result >> 1));
        lat += dlat;

        shift = 0;
        result = 0;

        do {
          let b = encoded.charCodeAt(index++) - 63;
          result |= (b & 0x1f) << shift;
          shift += 5;
        } while (result >= 0x20);

        let dlng = ((result & 1) ? ~(result >> 1) : (result >> 1));
        lng += dlng;

        poly.push([lat / 1E5, lng / 1E5]); // [lat, lng] format
      }

      return poly;
    };

    // Map My India routing response format (logging removed to reduce console noise)
    
    if (data.routes && Array.isArray(data.routes)) {
      const processedRoutes = data.routes.map((route: any, index: number) => {
        let coordinates: [number, number][] = [];
        
        // Processing route (logging removed to reduce console noise)
        
        // Handle different geometry formats
        if (route.geometry) {
          if (typeof route.geometry === 'string') {
            // Encoded polyline string - decode it (logging removed to reduce console noise)
            coordinates = decodePolyline(route.geometry);
          } else if (route.geometry.coordinates && Array.isArray(route.geometry.coordinates)) {
            // Already decoded coordinates (logging removed to reduce console noise)
            coordinates = route.geometry.coordinates;
          } else if (route.geometry.points) {
            // Sometimes MapMyIndia returns geometry.points as encoded string (logging removed to reduce console noise)
            coordinates = decodePolyline(route.geometry.points);
          }
          // Unknown geometry format (logging removed to reduce console noise)
        }
        // Route has no geometry property (logging removed to reduce console noise)
        
        const processedRoute = {
          distance: route.distance || 0,
          duration: route.duration || 0,
          geometry: {
            coordinates: coordinates,
            type: route.geometry?.type || 'LineString'
          },
          legs: route.legs || []
        };
        
        // Processed route (logging removed to reduce console noise)
        
        return processedRoute;
      });
      
      return {
        routes: processedRoutes,
        alternatives: data.alternative_routes || []
      };
    }

    // API response does not contain routes array (logging removed to reduce console noise)
    
    throw new Error(`Invalid routing response format. Response keys: ${Object.keys(data).join(', ')}`);
  }

  /**
   * Calculate ETA (Estimated Time of Arrival)
   */
  static async calculateETA(
    origin: [number, number],
    destination: [number, number],
    options: {
      withTraffic?: boolean;
    } = {}
  ): Promise<ETAResult> {
    const result = await this.getDirections(origin, destination, [], {
      steps: false,
      geometries: 'polyline',
      withTraffic: options.withTraffic,
    });

    const route = result.routes[0];
    if (!route) {
      throw new Error('No route found');
    }

    return {
      distance: route.distance,
      duration: route.duration,
      durationInTraffic: options.withTraffic ? route.duration : undefined,
      route: route.geometry.coordinates,
      summary: `ETA: ${Math.round(route.duration / 60)} minutes, ${Math.round(route.distance / 1000)}km`,
    };
  }

  /**
   * Distance Matrix API - Calculate travel times and distances between multiple points
   */
  static async getMatrix(
    sources: [number, number][], // [lat, lng]
    destinations: [number, number][], // [lat, lng]
    options: {
      vehicle?: 'car' | 'bike' | 'truck';
      withTraffic?: boolean;
    } = {}
  ): Promise<MatrixResult> {
    // Map My India format: lat1,lng1;lat2,lng2
    const sourcesStr = sources.map(s => `${s[0]},${s[1]}`).join(';');
    const destinationsStr = destinations.map(d => `${d[0]},${d[1]}`).join(';');

    const params = new URLSearchParams({
      origins: sourcesStr,
      destinations: destinationsStr,
      rtype: options.vehicle === 'bike' ? '1' : options.vehicle === 'truck' ? '2' : '0',
    });

    if (options.withTraffic) {
      params.append('withTraffic', 'true');
    }

    const url = `https://apis.mapmyindia.com/advancedmaps/v1/${this.API_KEY}/distance_matrix/driving?${params}`;
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Matrix API failed: ${response.statusText}`);
    }

    const data = await response.json();

    return {
      distances: data.distances || [],
      durations: data.durations || [],
      destinations: destinations.map((dest, i) => ({
        location: dest,
        name: data.destinations?.[i]?.name,
      })),
      sources: sources.map((src, i) => ({
        location: src,
        name: data.sources?.[i]?.name,
      })),
    };
  }

  /**
   * Traffic API - Get traffic information for a route
   */
  static async getTrafficInfo(
    origin: [number, number],
    destination: [number, number]
  ): Promise<TrafficInfo> {
    const route = await this.getDirections(origin, destination, [], {
      withTraffic: true,
    });

    const routeInfo = route.routes[0];
    if (!routeInfo) {
      throw new Error('No route found');
    }

    return {
      route: {
        distance: routeInfo.distance,
        duration: routeInfo.duration,
        durationInTraffic: routeInfo.duration,
      },
    };
  }

  /**
   * Search for places
   */
  static async searchPlaces(
    query: string,
    location: [number, number], // [lat, lng]
    options: {
      category?: string;
      radius?: number; // meters
      limit?: number;
    } = {}
  ): Promise<GeocodingResult[]> {
    // Use category in search query if provided
    const searchQuery = options.category ? `${options.category} ${query}`.trim() : query;
    const results = await this.geocode(searchQuery, {
      limit: options.limit || 10,
      region: 'IND'
    });

    return results;
  }

  /**
   * Explore nearby attractions
   */
  static async exploreNearby(
    location: [number, number], // [lat, lng]
    options: {
      category?: 'tourist' | 'museum' | 'park' | 'beach' | 'monument' | 'restaurant' | 'shopping';
      radius?: number; // meters
      limit?: number;
    } = {}
  ): Promise<Array<{
    id: string;
    name: string;
    type: string;
    location: [number, number];
    distance: number;
    description?: string;
  }>> {
    const categoryQueries: Record<string, string[]> = {
      tourist: ['tourist', 'attraction', 'landmark'],
      museum: ['museum', 'gallery'],
      park: ['park'],
      beach: ['beach'],
      monument: ['monument', 'memorial'],
      restaurant: ['restaurant'],
      shopping: ['shop', 'mall', 'market'],
    };

    const queries = options.category ? categoryQueries[options.category] || ['attraction'] : ['attraction'];
    const allResults: any[] = [];

    for (const query of queries) {
      try {
        const results = await this.geocode(query, {
          limit: options.limit || 5,
          region: 'IND'
        });

        allResults.push(
          ...results.map(result => ({
            id: result.place_id,
            name: result.placeName,
            type: options.category || 'attraction',
            location: [result.latitude, result.longitude] as [number, number],
            distance: this.calculateDistance(location, [result.latitude, result.longitude]),
            description: result.placeAddress,
          }))
        );
      } catch (error) {
        console.error(`Error searching for ${query}:`, error);
      }
    }

    // Calculate distances and sort
    return allResults
      .map(result => ({
        ...result,
        distance: this.calculateDistance(location, result.location)
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, options.limit || 10);
  }

  /**
   * Calculate distance between two points (Haversine formula)
   */
  private static calculateDistance(
    point1: [number, number],
    point2: [number, number]
  ): number {
    const R = 6371000; // Earth's radius in meters
    const [lat1, lng1] = point1;
    const [lat2, lng2] = point2;

    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Format distance for display
   */
  static formatDistance(meters: number): string {
    if (meters < 1000) {
      return `${Math.round(meters)}m`;
    }
    return `${(meters / 1000).toFixed(2)}km`;
  }

  /**
   * Format duration for display
   */
  static formatDuration(seconds: number): string {
    if (seconds < 60) {
      return `${Math.round(seconds)}s`;
    }
    if (seconds < 3600) {
      return `${Math.round(seconds / 60)}min`;
    }
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds % 3600) / 60);
    return `${hours}h ${minutes}min`;
  }

  /**
   * Generate shareable location URL
   */
  static generateLocationShareURL(location: [number, number], zoom: number = 15): string {
    const [lat, lng] = location;
    return `https://www.mapmyindia.com/map?lng=${lng}&lat=${lat}&zoom=${zoom}`;
  }

  /**
   * Generate shareable route URL
   */
  static generateRouteShareURL(
    origin: [number, number],
    destination: [number, number],
    waypoints: [number, number][] = []
  ): string {
    const coords = [
      `${origin[1]},${origin[0]}`,
      ...waypoints.map(wp => `${wp[1]},${wp[0]}`),
      `${destination[1]},${destination[0]}`
    ].join(';');
    
    return `https://www.mapmyindia.com/routes?route=${coords}`;
  }
}

export default MapMyIndiaApiService;
