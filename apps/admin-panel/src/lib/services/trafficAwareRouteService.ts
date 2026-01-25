/**
 * Traffic-Aware Route Service with Caching
 * Provides cached route calculations to prevent excessive API calls
 * CRITICAL: Only call this when responder is assigned, NOT repeatedly
 */

import MapMyIndiaApiService from './mapmyindiaApiService';
import { Responder } from '@/types/sos';
import { getResponderVehicleType } from './intelligentResponderService';

interface RouteCacheEntry {
  route: {
    polyline: [number, number][];
    eta: number; // seconds
    distance: number; // meters
    trafficDelay?: number; // seconds
  };
  timestamp: number;
}

// Route cache (2 minute TTL)
const routeCache = new Map<string, RouteCacheEntry>();
const CACHE_TTL = 2 * 60 * 1000; // 2 minutes

/**
 * Get cache key for route
 */
function getCacheKey(
  responder: Responder,
  sosLocation: { lat: number; lng: number }
): string {
  // Round coordinates to ~10m precision for cache key
  const roundedLat = Math.round(sosLocation.lat * 10000) / 10000;
  const roundedLng = Math.round(sosLocation.lng * 10000) / 10000;
  return `${responder.id}-${roundedLat},${roundedLng}`;
}

/**
 * Get traffic-aware route with caching
 * ⚠️ CRITICAL: Only call this when responder is assigned, NOT repeatedly
 */
export async function getTrafficAwareRoute(
  responder: Responder,
  sosLocation: { lat: number; lng: number },
  options: {
    withTraffic?: boolean;
    forceRefresh?: boolean;
  } = {}
): Promise<{
  polyline: [number, number][];
  eta: number;
  distance: number;
  trafficDelay?: number;
}> {
  const cacheKey = getCacheKey(responder, sosLocation);

  // Check cache (unless force refresh)
  if (!options.forceRefresh) {
    const cached = routeCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      console.log(`✅ Using cached route for responder ${responder.id}`);
      return cached.route;
    }
  }

  console.log(
    `🗺️ Calculating traffic-aware route: Responder ${responder.id} → SOS`
  );

  try {
    const vehicleType = getResponderVehicleType(responder);

    const result = await MapMyIndiaApiService.getDirections(
      [responder.latitude!, responder.longitude!],
      [sosLocation.lat, sosLocation.lng],
      [], // No waypoints
      {
        geometries: 'polyline',
        overview: 'full',
        steps: true,
        withTraffic: options.withTraffic ?? true,
        vehicle: vehicleType,
      }
    );

    if (!result.routes || result.routes.length === 0) {
      throw new Error('No route found');
    }

    const route = result.routes[0];
    const routeData = {
      polyline: route.geometry.coordinates as [number, number][],
      eta: route.duration, // seconds
      distance: route.distance, // meters
      trafficDelay: route.duration, // MapMyIndia includes traffic in duration
    };

    // Cache it
    routeCache.set(cacheKey, {
      route: routeData,
      timestamp: Date.now(),
    });

    // Clean up old cache entries (older than 10 minutes)
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    for (const [key, entry] of routeCache.entries()) {
      if (entry.timestamp < tenMinutesAgo) {
        routeCache.delete(key);
      }
    }

    console.log(
      `✅ Route calculated: ${(routeData.distance / 1000).toFixed(2)}km, ETA: ${Math.round(routeData.eta / 60)}min`
    );

    return routeData;
  } catch (error) {
    console.error('❌ Route calculation failed:', error);
    throw error;
  }
}

/**
 * Clear route cache (useful for testing or forced refresh)
 */
export function clearRouteCache(): void {
  routeCache.clear();
  console.log('🗑️ Route cache cleared');
}

/**
 * Get cache statistics
 */
export function getRouteCacheStats(): {
  size: number;
  entries: Array<{ key: string; age: number }>;
} {
  const entries = Array.from(routeCache.entries()).map(([key, entry]) => ({
    key,
    age: Date.now() - entry.timestamp,
  }));

  return {
    size: routeCache.size,
    entries,
  };
}
