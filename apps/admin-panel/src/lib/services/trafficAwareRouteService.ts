/**
 * Route Service with Caching (FREE - No API costs)
 * Provides cached route calculations using Haversine formula
 * CRITICAL: Only call this when responder is assigned, NOT repeatedly
 * 
 * ✅ FREE FEATURES:
 * - Haversine distance calculation
 * - ETA estimation based on average speed
 * - Straight-line route visualization
 * - Zero API costs
 */

import { calculateDistanceAndETA, haversineDistance } from '@/lib/utils/haversine';
import { Responder } from '@/types/sos';
import { getResponderVehicleType } from './intelligentResponderService';

interface RouteCacheEntry {
  route: {
    polyline: [number, number][];
    eta: number; // seconds
    distance: number; // meters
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
 * Generate straight-line route polyline
 */
function generateRoutePolyline(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  numPoints: number = 20
): [number, number][] {
  const polyline: [number, number][] = [];
  
  for (let i = 0; i <= numPoints; i++) {
    const ratio = i / numPoints;
    const lat = from.lat + (to.lat - from.lat) * ratio;
    const lng = from.lng + (to.lng - from.lng) * ratio;
    polyline.push([lat, lng]);
  }
  
  return polyline;
}

/**
 * Get route with caching (FREE - uses Haversine formula)
 * ⚠️ CRITICAL: Only call this when responder is assigned, NOT repeatedly
 */
export async function getTrafficAwareRoute(
  responder: Responder,
  sosLocation: { lat: number; lng: number },
  options: {
    forceRefresh?: boolean;
  } = {}
): Promise<{
  polyline: [number, number][];
  eta: number;
  distance: number;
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
    `🗺️ Calculating route (FREE - Haversine): Responder ${responder.id} → SOS`
  );

  try {
    const vehicleType = getResponderVehicleType(responder);
    
    // Get average speed based on vehicle type
    const speeds: Record<string, number> = {
      ambulance: 50,
      police: 45,
      fire: 40,
      car: 35,
    };
    const averageSpeed = speeds[vehicleType] || 35;

    // Calculate distance and ETA using Haversine formula
    const { distance, eta } = calculateDistanceAndETA(
      { lat: responder.latitude!, lng: responder.longitude! },
      sosLocation,
      averageSpeed
    );

    // Generate straight-line polyline for visualization
    const polyline = generateRoutePolyline(
      { lat: responder.latitude!, lng: responder.longitude! },
      sosLocation
    );

    const routeData = {
      polyline,
      eta, // seconds
      distance, // meters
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
      `✅ Route calculated (Haversine): ${(routeData.distance / 1000).toFixed(2)}km, ETA: ${Math.round(routeData.eta / 60)}min`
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
