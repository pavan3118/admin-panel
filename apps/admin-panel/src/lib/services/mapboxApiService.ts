/**
 * Comprehensive Mapbox API Service
 * Provides all Google Maps-like functionality using Mapbox APIs:
 * - Geocoding API
 * - Directions API
 * - Matrix API
 * - Traffic Data
 * - Place Search
 * - Isochrones
 */

import { MAPBOX_CONFIG } from '@/lib/mapbox';

export interface GeocodingResult {
  id: string;
  type: string;
  place_name: string;
  center: [number, number]; // [lng, lat]
  geometry: {
    type: string;
    coordinates: [number, number];
  };
  properties?: {
    accuracy?: string;
    address?: string;
    category?: string;
    maki?: string;
    short_code?: string;
    wikidata?: string;
  };
  context?: Array<{
    id: string;
    text: string;
    short_code?: string;
  }>;
}

export interface DirectionsResult {
  routes: Array<{
    geometry: {
      coordinates: [number, number][];
      type: string;
    };
    legs: Array<{
      distance: number; // in meters
      duration: number; // in seconds
      steps: Array<{
        distance: number;
        duration: number;
        geometry: {
          coordinates: [number, number][];
        };
        maneuver: {
          type: string;
          instruction: string;
          modifier?: string;
        };
      }>;
    }>;
    duration: number;
    distance: number;
    weight: number;
    weight_name: string;
  }>;
  waypoints: Array<{
    distance: number;
    name: string;
    location: [number, number];
  }>;
  code: string;
  uuid: string;
}

export interface RouteOption {
  id: string;
  distance: number; // meters
  duration: number; // seconds
  geometry: [number, number][];
  instructions: string[];
  summary?: string;
}

export interface TrafficIncident {
  id: string;
  type: 'accident' | 'construction' | 'road_closure' | 'congestion' | 'other';
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  location: [number, number];
  startTime?: Date;
  endTime?: Date;
}

export interface PlaceSearchResult {
  id: string;
  name: string;
  category: string;
  address: string;
  location: [number, number];
  distance?: number;
  phone?: string;
  website?: string;
  rating?: number;
  hours?: string;
}

export interface NearbyAttraction {
  id: string;
  name: string;
  type: string;
  location: [number, number];
  distance: number;
  description?: string;
  rating?: number;
  image?: string;
}

export interface ETAResult {
  distance: number; // meters
  duration: number; // seconds
  durationInTraffic?: number; // seconds
  route: [number, number][];
  summary: string;
}

export interface MatrixResult {
  durations: number[][]; // in seconds
  distances: number[][]; // in meters
  destinations: Array<{
    location: [number, number];
    name?: string;
  }>;
  sources: Array<{
    location: [number, number];
    name?: string;
  }>;
}

class MapboxApiService {
  private static readonly BASE_URL = 'https://api.mapbox.com';
  private static readonly ACCESS_TOKEN = MAPBOX_CONFIG.accessToken;

  /**
   * Geocoding API - Convert addresses to coordinates
   */
  static async geocode(query: string, options: {
    proximity?: [number, number];
    bbox?: [[number, number], [number, number]];
    types?: string[];
    country?: string;
    limit?: number;
  } = {}): Promise<GeocodingResult[]> {
    const params = new URLSearchParams({
      access_token: this.ACCESS_TOKEN,
      limit: String(options.limit || 5),
    });

    if (options.proximity) {
      params.append('proximity', `${options.proximity[0]},${options.proximity[1]}`);
    }

    if (options.bbox) {
      params.append('bbox', `${options.bbox[0][0]},${options.bbox[0][1]},${options.bbox[1][0]},${options.bbox[1][1]}`);
    }

    if (options.types) {
      params.append('types', options.types.join(','));
    }

    if (options.country) {
      params.append('country', options.country);
    }

    const response = await fetch(
      `${this.BASE_URL}/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?${params}`
    );

    if (!response.ok) {
      throw new Error(`Geocoding failed: ${response.statusText}`);
    }

    const data = await response.json();
    return data.features.map((feature: any) => ({
      id: feature.id,
      type: feature.type,
      place_name: feature.place_name,
      center: feature.center,
      geometry: feature.geometry,
      properties: feature.properties,
      context: feature.context,
    }));
  }

  /**
   * Reverse Geocoding - Convert coordinates to addresses
   */
  static async reverseGeocode(lng: number, lat: number, options: {
    types?: string[];
    limit?: number;
  } = {}): Promise<GeocodingResult[]> {
    const params = new URLSearchParams({
      access_token: this.ACCESS_TOKEN,
      limit: String(options.limit || 1),
    });

    if (options.types) {
      params.append('types', options.types.join(','));
    }

    const response = await fetch(
      `${this.BASE_URL}/geocoding/v5/mapbox.places/${lng},${lat}.json?${params}`
    );

    if (!response.ok) {
      throw new Error(`Reverse geocoding failed: ${response.statusText}`);
    }

    const data = await response.json();
    return data.features.map((feature: any) => ({
      id: feature.id,
      type: feature.type,
      place_name: feature.place_name,
      center: feature.center,
      geometry: feature.geometry,
      properties: feature.properties,
      context: feature.context,
    }));
  }

  /**
   * Directions API - Get directions between points
   */
  static async getDirections(
    origin: [number, number],
    destination: [number, number],
    waypoints: [number, number][] = [],
    options: {
      profile?: 'driving' | 'walking' | 'cycling' | 'driving-traffic';
      alternatives?: boolean;
      geometries?: 'geojson' | 'polyline' | 'polyline6';
      overview?: 'full' | 'simplified' | 'false';
      steps?: boolean;
      annotations?: string[];
      language?: string;
    } = {}
  ): Promise<DirectionsResult> {
    const profile = options.profile || 'driving-traffic';
    const coordinates = [
      ...origin,
      ...waypoints.flat(),
      ...destination,
    ].join(';');

    const params = new URLSearchParams({
      access_token: this.ACCESS_TOKEN,
      geometries: options.geometries || 'geojson',
      overview: options.overview || 'full',
      steps: String(options.steps !== false),
      alternatives: String(options.alternatives || false),
    });

    if (options.annotations) {
      params.append('annotations', options.annotations.join(','));
    }

    if (options.language) {
      params.append('language', options.language);
    }

    const response = await fetch(
      `${this.BASE_URL}/directions/v5/mapbox/${profile}/${coordinates}?${params}`
    );

    if (!response.ok) {
      throw new Error(`Directions API failed: ${response.statusText}`);
    }

    return await response.json();
  }

  /**
   * Get alternate route suggestions
   */
  static async getAlternateRoutes(
    origin: [number, number],
    destination: [number, number],
    options: {
      maxAlternatives?: number;
      profile?: 'driving' | 'walking' | 'cycling' | 'driving-traffic';
    } = {}
  ): Promise<RouteOption[]> {
    const result = await this.getDirections(origin, destination, [], {
      profile: options.profile || 'driving-traffic',
      alternatives: true,
      steps: true,
      geometries: 'geojson',
    });

    return result.routes.map((route, index) => ({
      id: `route-${index}`,
      distance: route.distance,
      duration: route.duration,
      geometry: route.geometry.coordinates,
      instructions: route.legs.flatMap(leg =>
        leg.steps.map(step => step.maneuver.instruction)
      ),
      summary: `${Math.round(route.distance / 1000)}km, ${Math.round(route.duration / 60)}min`,
    }));
  }

  /**
   * Calculate ETA (Estimated Time of Arrival)
   */
  static async calculateETA(
    origin: [number, number],
    destination: [number, number],
    options: {
      profile?: 'driving' | 'walking' | 'cycling' | 'driving-traffic';
      departureTime?: Date;
    } = {}
  ): Promise<ETAResult> {
    const profile = options.profile || 'driving-traffic';
    const result = await this.getDirections(origin, destination, [], {
      profile,
      steps: false,
      geometries: 'geojson',
    });

    const route = result.routes[0];
    if (!route) {
      throw new Error('No route found');
    }

    return {
      distance: route.distance,
      duration: route.duration,
      durationInTraffic: profile === 'driving-traffic' ? route.duration : undefined,
      route: route.geometry.coordinates,
      summary: `ETA: ${Math.round(route.duration / 60)} minutes, ${Math.round(route.distance / 1000)}km`,
    };
  }

  /**
   * Matrix API - Calculate travel times and distances between multiple points
   */
  static async getMatrix(
    sources: [number, number][],
    destinations: [number, number][],
    options: {
      profile?: 'driving' | 'walking' | 'cycling' | 'driving-traffic';
      annotations?: ('distance' | 'duration' | 'duration,distance')[];
    } = {}
  ): Promise<MatrixResult> {
    const profile = options.profile || 'driving-traffic';
    const coordinates = [
      ...sources.map(s => `${s[0]},${s[1]}`).join(';'),
      ';',
      ...destinations.map(d => `${d[0]},${d[1]}`).join(';'),
    ].join('');

    const params = new URLSearchParams({
      access_token: this.ACCESS_TOKEN,
      annotations: (options.annotations || ['duration', 'distance']).join(','),
    });

    const response = await fetch(
      `${this.BASE_URL}/directions-matrix/v1/mapbox/${profile}/${coordinates}?${params}`
    );

    if (!response.ok) {
      throw new Error(`Matrix API failed: ${response.statusText}`);
    }

    const data = await response.json();
    return {
      durations: data.durations || [],
      distances: data.distances || [],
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
   * Search for places (restaurants, schools, hospitals, ATMs, shops, etc.)
   */
  static async searchPlaces(
    query: string,
    location: [number, number],
    options: {
      category?: 'restaurant' | 'school' | 'hospital' | 'atm' | 'shop' | 'gas_station' | 'pharmacy' | 'hotel';
      radius?: number; // meters
      limit?: number;
    } = {}
  ): Promise<PlaceSearchResult[]> {
    const categoryTypes: Record<string, string[]> = {
      restaurant: ['restaurant', 'cafe', 'fast_food'],
      school: ['school', 'university'],
      hospital: ['hospital', 'clinic', 'doctor'],
      atm: ['atm'],
      shop: ['shop', 'store', 'mall'],
      gas_station: ['gas_station', 'fuel'],
      pharmacy: ['pharmacy'],
      hotel: ['hotel', 'lodging'],
    };

    const types = options.category ? categoryTypes[options.category] || [] : [];

    const results = await this.geocode(query, {
      proximity: location,
      types,
      limit: options.limit || 10,
    });

    return results.map((result, index) => ({
      id: result.id,
      name: result.place_name.split(',')[0],
      category: options.category || 'place',
      address: result.place_name,
      location: result.center,
      distance: this.calculateDistance(location, result.center),
    }));
  }

  /**
   * Explore nearby attractions
   */
  static async exploreNearby(
    location: [number, number],
    options: {
      category?: 'tourist' | 'museum' | 'park' | 'beach' | 'monument' | 'restaurant' | 'shopping';
      radius?: number; // meters
      limit?: number;
    } = {}
  ): Promise<NearbyAttraction[]> {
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

    const allResults: NearbyAttraction[] = [];

    for (const query of queries) {
      try {
        const results = await this.geocode(query, {
          proximity: location,
          limit: options.limit || 5,
        });

        allResults.push(
          ...results.map(result => ({
            id: result.id,
            name: result.place_name.split(',')[0],
            type: options.category || 'attraction',
            location: result.center,
            distance: this.calculateDistance(location, result.center),
            description: result.place_name,
          }))
        );
      } catch (error) {
        console.error(`Error searching for ${query}:`, error);
      }
    }

    // Sort by distance and limit results
    return allResults
      .sort((a, b) => a.distance - b.distance)
      .slice(0, options.limit || 10);
  }

  /**
   * Get traffic incidents (using traffic data layers)
   * Note: Mapbox doesn't have a direct traffic incidents API like Google,
   * but we can simulate this using traffic-aware routing and custom data
   */
  static async getTrafficIncidents(
    bounds: [[number, number], [number, number]],
    options: {
      types?: ('accident' | 'construction' | 'road_closure' | 'congestion')[];
    } = {}
  ): Promise<TrafficIncident[]> {
    // Note: Mapbox doesn't provide direct traffic incident data
    // This would need to integrate with a third-party service like TomTom or HERE
    // For now, we'll return an empty array with a note about implementation
    
    console.warn('Traffic incidents API requires third-party integration (TomTom, HERE, etc.)');
    
    // Placeholder implementation
    return [];
  }

  /**
   * Plan multi-stop route
   */
  static async planMultiStopRoute(
    waypoints: [number, number][],
    options: {
      optimize?: boolean;
      profile?: 'driving' | 'walking' | 'cycling' | 'driving-traffic';
      roundtrip?: boolean;
    } = {}
  ): Promise<DirectionsResult> {
    if (waypoints.length < 2) {
      throw new Error('At least 2 waypoints required');
    }

    const origin = waypoints[0];
    const destination = waypoints[waypoints.length - 1];
    const intermediatePoints = waypoints.slice(1, -1);

    return await this.getDirections(origin, destination, intermediatePoints, {
      profile: options.profile || 'driving-traffic',
      steps: true,
      geometries: 'geojson',
      alternatives: false,
    });
  }

  /**
   * Share route - Generate shareable route URL
   */
  static generateRouteShareURL(
    origin: [number, number],
    destination: [number, number],
    waypoints: [number, number][] = []
  ): string {
    const coordinates = [
      ...origin,
      ...waypoints.flat(),
      ...destination,
    ].map((coord, index) => 
      index % 2 === 0 ? coord.toFixed(6) : coord.toFixed(6)
    ).join(',');

    const params = new URLSearchParams({
      coordinates,
      access_token: this.ACCESS_TOKEN,
    });

    return `${this.BASE_URL}/directions/v5/mapbox/driving-traffic/${coordinates}?${params}`;
  }

  /**
   * Share location - Generate shareable location URL
   */
  static generateLocationShareURL(location: [number, number], zoom: number = 15): string {
    const [lng, lat] = location;
    return `https://www.mapbox.com/mapbox-gl-js/example.html?lng=${lng}&lat=${lat}&zoom=${zoom}`;
  }

  /**
   * Calculate distance between two points (Haversine formula)
   */
  private static calculateDistance(
    point1: [number, number],
    point2: [number, number]
  ): number {
    const R = 6371000; // Earth's radius in meters
    const [lng1, lat1] = point1;
    const [lng2, lat2] = point2;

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
   * Get isochrone (travel time contours)
   */
  static async getIsochrone(
    center: [number, number],
    options: {
      profile?: 'driving' | 'walking' | 'cycling' | 'driving-traffic';
      contours?: number[]; // minutes
    } = {}
  ): Promise<any> {
    const profile = options.profile || 'driving-traffic';
    const contours = options.contours || [5, 10, 15, 20, 30];

    const params = new URLSearchParams({
      access_token: this.ACCESS_TOKEN,
      contours_minutes: contours.join(','),
      polygons: 'true',
      geometries: 'geojson',
    });

    const response = await fetch(
      `${this.BASE_URL}/isochrone/v1/mapbox/${profile}/${center[0]},${center[1]}?${params}`
    );

    if (!response.ok) {
      throw new Error(`Isochrone API failed: ${response.statusText}`);
    }

    return await response.json();
  }
}

export default MapboxApiService;
