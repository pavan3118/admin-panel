/**
 * Route Calculation Service with ETA (FREE - No API costs)
 * Handles complete route loop calculations: Admin → User → Responder → Admin
 * Uses Haversine formula for distance and ETA calculations
 * 
 * ✅ FREE FEATURES:
 * - Haversine distance calculation (mathematical formula)
 * - ETA estimation based on average speed
 * - Straight-line route visualization (no paid routing API)
 * - Zero API costs
 * 
 * ❌ NOT USED (to keep costs at ₹0):
 * - Distance Matrix API
 * - Turn-by-turn navigation
 * - Live traffic routing
 * - Continuous API polling
 */

import { calculateDistanceAndETA, haversineDistance } from '@/lib/utils/haversine';
import type { ResponderWithLocation } from './responderDataService';
import type { SOSEvent } from '@/types/sos';

// ===========================
// Types & Interfaces
// ===========================

export interface RoutePoint {
  lat: number;
  lng: number;
  name: string;
  type: 'admin' | 'user' | 'responder';
}

export interface RouteSegment {
  id: string;
  from: RoutePoint;
  to: RoutePoint;
  coordinates: [number, number][]; // [lat, lng] pairs following actual roads
  distance: number; // meters
  duration: number; // seconds
  eta: string; // formatted time
  color: string;
  weight: number;
  opacity: number;
}

export interface RouteLoop {
  eventId: string;
  segments: RouteSegment[];
  totalDistance: number; // meters
  totalDuration: number; // seconds
  totalETA: string;
  summary: {
    adminToUser: RouteSegment | null;
    userToResponder: RouteSegment | null;
    responderToAdmin: RouteSegment | null;
  };
}

export interface RouteCalculationOptions {
  vehicle?: 'car' | 'bike' | 'foot';
  timeout?: number; // milliseconds
  // Note: withTraffic removed - using free Haversine calculation only
}

export interface RouteCalculationResult {
  success: boolean;
  loops: RouteLoop[];
  errors: Array<{
    eventId: string;
    message: string;
  }>;
  stats: {
    totalRoutes: number;
    successfulRoutes: number;
    failedRoutes: number;
    totalDistance: number;
    averageDuration: number;
  };
}

// ===========================
// Route Color Configuration
// ===========================

const ROUTE_COLORS = {
  ADMIN_TO_USER: '#4285F4',      // Google Maps Blue
  USER_TO_RESPONDER: '#FF6B00',  // Orange
  RESPONDER_TO_ADMIN: '#22c55e', // Green
} as const;

const ROUTE_WEIGHTS = {
  PRIMARY: 8,
  SECONDARY: 6,
} as const;

// ===========================
// Helper Functions
// ===========================

/**
 * Format ETA time from duration in seconds
 */
function formatETA(durationSeconds: number): string {
  const now = new Date();
  const etaDate = new Date(now.getTime() + durationSeconds * 1000);
  return etaDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Format duration for display
 */
function formatDuration(durationSeconds: number): string {
  const hours = Math.floor(durationSeconds / 3600);
  const minutes = Math.floor((durationSeconds % 3600) / 60);
  const seconds = durationSeconds % 60;

  if (hours > 0) {
    return `${hours} hr ${minutes} min`;
  } else if (minutes > 0) {
    return seconds > 0 ? `${minutes} min ${seconds} sec` : `${minutes} min`;
  } else {
    return `${seconds} sec`;
  }
}

/**
 * Find nearest responder to a location
 */
function findNearestResponder(
  location: { lat: number; lng: number },
  responders: ResponderWithLocation[]
): ResponderWithLocation | null {
  if (responders.length === 0) return null;

  let nearestResponder: ResponderWithLocation | null = null;
  let minDistance = Infinity;

  for (const responder of responders) {
    if (
      responder.latitude &&
      responder.longitude &&
      !isNaN(responder.latitude) &&
      !isNaN(responder.longitude) &&
      responder.latitude !== 0 &&
      responder.longitude !== 0
    ) {
      // Calculate straight-line distance (Euclidean)
      const distance = Math.sqrt(
        Math.pow(responder.latitude - location.lat, 2) +
          Math.pow(responder.longitude - location.lng, 2)
      );

      if (distance < minDistance) {
        minDistance = distance;
        nearestResponder = responder;
      }
    }
  }

  return nearestResponder;
}

/**
 * Validate coordinates
 */
function validateCoordinates(lat: number, lng: number): boolean {
  return (
    !isNaN(lat) &&
    !isNaN(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    lat !== 0 &&
    lng !== 0
  );
}

/**
 * Generate simple straight-line route coordinates (FREE)
 * Creates a polyline with intermediate points for smoother visualization
 * This is a visual representation only - actual distance uses Haversine formula
 */
function generateStraightLineRoute(
  from: RoutePoint,
  to: RoutePoint,
  numPoints: number = 20
): [number, number][] {
  const coordinates: [number, number][] = [];
  
  // Add start point
  coordinates.push([from.lat, from.lng]);
  
  // Generate intermediate points for smoother line
  for (let i = 1; i < numPoints; i++) {
    const ratio = i / numPoints;
    const lat = from.lat + (to.lat - from.lat) * ratio;
    const lng = from.lng + (to.lng - from.lng) * ratio;
    coordinates.push([lat, lng]);
  }
  
  // Add end point
  coordinates.push([to.lat, to.lng]);
  
  return coordinates;
}

/**
 * Get average speed based on vehicle type (for ETA calculation)
 */
function getAverageSpeed(vehicle?: 'car' | 'bike' | 'foot'): number {
  const speeds: Record<string, number> = {
    car: 35,   // km/h - city driving
    bike: 25,  // km/h - motorcycle
    foot: 5,   // km/h - walking
  };
  return speeds[vehicle || 'car'] || 35;
}

/**
 * Calculate route between two points using Haversine formula (FREE)
 * Returns straight-line route visualization with Haversine distance/ETA
 */
async function calculateRoute(
  from: RoutePoint,
  to: RoutePoint,
  options: RouteCalculationOptions = {}
): Promise<{
  coordinates: [number, number][];
  distance: number;
  duration: number;
  error?: string;
}> {
  try {
    console.log(`🔍 Calculating route (FREE): ${from.name} → ${to.name}`);

    // Calculate distance using Haversine formula
    const distance = haversineDistance(from.lat, from.lng, to.lat, to.lng);
    
    // Calculate ETA based on average speed
    const averageSpeed = getAverageSpeed(options.vehicle);
    const duration = calculateDistanceAndETA(
      { lat: from.lat, lng: from.lng },
      { lat: to.lat, lng: to.lng },
      averageSpeed
    ).eta;

    // Generate straight-line route coordinates for visualization
    const coordinates = generateStraightLineRoute(from, to);

    console.log(
      `✅ Route calculated (Haversine): ${(distance / 1000).toFixed(2)}km, ${Math.round(
        duration / 60
      )}min`
    );

    return { coordinates, distance, duration };
  } catch (error: any) {
    console.warn(`⚠️ Route calculation failed: ${from.name} → ${to.name}`, error);
    return {
      coordinates: [],
      distance: 0,
      duration: 0,
      error: error.message || 'Route calculation failed',
    };
  }
}

// ===========================
// Main Route Calculation Service
// ===========================

/**
 * Calculate complete route loop for a single SOS event
 * Creates: Admin → User → Responder → Admin
 */
export async function calculateRouteLoopForEvent(
  event: SOSEvent,
  adminLocation: { lat: number; lng: number },
  responders: ResponderWithLocation[],
  options: RouteCalculationOptions = {}
): Promise<RouteLoop | null> {
  try {
    // Validate event coordinates
    if (!validateCoordinates(event.latitude, event.longitude)) {
      console.warn(
        `⚠️ Event ${event.id} has invalid coordinates: (${event.latitude}, ${event.longitude})`
      );
      return null;
    }

    // Validate admin coordinates
    if (!validateCoordinates(adminLocation.lat, adminLocation.lng)) {
      console.warn(
        `⚠️ Admin location invalid: (${adminLocation.lat}, ${adminLocation.lng})`
      );
      return null;
    }

    // Create route points
    const adminPoint: RoutePoint = {
      lat: adminLocation.lat,
      lng: adminLocation.lng,
      name: 'Admin',
      type: 'admin',
    };

    const userPoint: RoutePoint = {
      lat: event.latitude,
      lng: event.longitude,
      name: event.user?.name || event.user?.full_name || 'User',
      type: 'user',
    };

    // Find nearest responder
    const nearestResponder = findNearestResponder(
      { lat: event.latitude, lng: event.longitude },
      responders
    );

    console.log(`🗺️ Creating route loop for event ${event.id}:`);
    console.log(`   Admin: (${adminPoint.lat}, ${adminPoint.lng})`);
    console.log(`   User: (${userPoint.lat}, ${userPoint.lng})`);
    console.log(
      `   Responder: ${
        nearestResponder
          ? `(${nearestResponder.latitude}, ${nearestResponder.longitude})`
          : 'Not found'
      }`
    );

    const segments: RouteSegment[] = [];
    let cumulativeDuration = 0;

    // ROUTE 1: Admin → User
    const route1 = await calculateRoute(adminPoint, userPoint, options);
    if (route1.coordinates.length >= 2) {
      const segment: RouteSegment = {
        id: `route-admin-user-${event.id}`,
        from: adminPoint,
        to: userPoint,
        coordinates: route1.coordinates,
        distance: route1.distance,
        duration: route1.duration,
        eta: formatETA(route1.duration),
        color: ROUTE_COLORS.ADMIN_TO_USER,
        weight: ROUTE_WEIGHTS.PRIMARY,
        opacity: 1.0,
      };
      segments.push(segment);
      cumulativeDuration += route1.duration;
    }

    // ROUTE 2: User → Responder (if responder exists)
    let route2Segment: RouteSegment | null = null;
    if (nearestResponder) {
      const responderPoint: RoutePoint = {
        lat: nearestResponder.latitude!,
        lng: nearestResponder.longitude!,
        name:
          nearestResponder.name ||
          nearestResponder.organization_name ||
          'Responder',
        type: 'responder',
      };

      const route2 = await calculateRoute(userPoint, responderPoint, options);
      if (route2.coordinates.length >= 2) {
        route2Segment = {
          id: `route-user-responder-${event.id}`,
          from: userPoint,
          to: responderPoint,
          coordinates: route2.coordinates,
          distance: route2.distance,
          duration: route2.duration,
          eta: formatETA(cumulativeDuration + route2.duration),
          color: ROUTE_COLORS.USER_TO_RESPONDER,
          weight: ROUTE_WEIGHTS.PRIMARY,
          opacity: 1.0,
        };
        segments.push(route2Segment);
        cumulativeDuration += route2.duration;

        // ROUTE 3: Responder → Admin (complete the loop)
        const route3 = await calculateRoute(responderPoint, adminPoint, options);
        if (route3.coordinates.length >= 2) {
          const segment: RouteSegment = {
            id: `route-responder-admin-${event.id}`,
            from: responderPoint,
            to: adminPoint,
            coordinates: route3.coordinates,
            distance: route3.distance,
            duration: route3.duration,
            eta: formatETA(cumulativeDuration + route3.duration),
            color: ROUTE_COLORS.RESPONDER_TO_ADMIN,
            weight: ROUTE_WEIGHTS.SECONDARY,
            opacity: 0.8,
          };
          segments.push(segment);
          cumulativeDuration += route3.duration;
        }
      }
    }

    // Calculate totals
    const totalDistance = segments.reduce((sum, seg) => sum + seg.distance, 0);
    const totalDuration = segments.reduce((sum, seg) => sum + seg.duration, 0);

    const routeLoop: RouteLoop = {
      eventId: event.id,
      segments,
      totalDistance,
      totalDuration,
      totalETA: formatETA(totalDuration),
      summary: {
        adminToUser: segments.find((s) => s.id.includes('admin-user')) || null,
        userToResponder: route2Segment,
        responderToAdmin:
          segments.find((s) => s.id.includes('responder-admin')) || null,
      },
    };

    console.log(`🔄 Complete route loop for event ${event.id}:`);
    console.log(`   Total routes: ${segments.length}`);
    console.log(`   Total distance: ${(totalDistance / 1000).toFixed(2)}km`);
    console.log(`   Total duration: ${formatDuration(totalDuration)}`);

    return routeLoop;
  } catch (error) {
    console.error(`❌ Error creating route loop for event ${event.id}:`, error);
    return null;
  }
}

/**
 * Calculate route loops for multiple SOS events
 */
export async function calculateRouteLoopsForEvents(
  events: SOSEvent[],
  adminLocation: { lat: number; lng: number },
  responders: ResponderWithLocation[],
  options: RouteCalculationOptions = {}
): Promise<RouteCalculationResult> {
  console.log(
    `🔄 Calculating route loops for ${events.length} events with ${responders.length} responders`
  );

  const loops: RouteLoop[] = [];
  const errors: Array<{ eventId: string; message: string }> = [];
  let totalRoutes = 0;
  let successfulRoutes = 0;

  for (const event of events) {
    try {
      const loop = await calculateRouteLoopForEvent(
        event,
        adminLocation,
        responders,
        options
      );

      if (loop && loop.segments.length > 0) {
        loops.push(loop);
        totalRoutes += loop.segments.length;
        successfulRoutes += loop.segments.length;
      } else {
        errors.push({
          eventId: event.id,
          message: 'No valid routes calculated',
        });
      }
    } catch (error: any) {
      errors.push({
        eventId: event.id,
        message: error.message || 'Unknown error',
      });
    }
  }

  // Calculate statistics
  const totalDistance = loops.reduce((sum, loop) => sum + loop.totalDistance, 0);
  const averageDuration =
    loops.length > 0
      ? loops.reduce((sum, loop) => sum + loop.totalDuration, 0) / loops.length
      : 0;

  const result: RouteCalculationResult = {
    success: loops.length > 0,
    loops,
    errors,
    stats: {
      totalRoutes,
      successfulRoutes,
      failedRoutes: totalRoutes - successfulRoutes,
      totalDistance,
      averageDuration,
    },
  };

  console.log(`✅ Route calculation complete:`, result.stats);

  return result;
}

/**
 * Convert route loops to Leaflet-compatible format
 */
export function convertRouteLoopsToLeafletFormat(
  loops: RouteLoop[]
): Array<{
  id: string;
  coordinates: [number, number][];
  color: string;
  weight: number;
  opacity: number;
  distance: number;
  duration: number;
  eta: string;
  routeInfo: {
    distance: number;
    duration: number;
    segments: Array<{
      distance: number;
      duration: number;
      from: string;
      to: string;
    }>;
  };
}> {
  const routes: any[] = [];

  for (const loop of loops) {
    for (const segment of loop.segments) {
      routes.push({
        id: segment.id,
        coordinates: segment.coordinates,
        color: segment.color,
        weight: segment.weight,
        opacity: segment.opacity,
        distance: segment.distance,
        duration: segment.duration,
        eta: segment.eta,
        routeInfo: {
          distance: segment.distance,
          duration: segment.duration,
          segments: [
            {
              distance: segment.distance,
              duration: segment.duration,
              from: segment.from.name,
              to: segment.to.name,
            },
          ],
        },
      });
    }
  }

  return routes;
}

/**
 * Quick validation check
 */
export function validateRouteCalculationSetup(
  events: SOSEvent[],
  responders: ResponderWithLocation[]
): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Check for active events
  if (events.length === 0) {
    errors.push('No SOS events provided');
  }

  // Check for responders
  if (responders.length === 0) {
    errors.push('No responders available with valid locations');
    warnings.push(
      'Run quick_fix_responder_locations.sql to add responder location data'
    );
  }

  // Check event coordinates
  const eventsWithInvalidCoords = events.filter(
    (e) => !validateCoordinates(e.latitude, e.longitude)
  );
  if (eventsWithInvalidCoords.length > 0) {
    warnings.push(
      `${eventsWithInvalidCoords.length} event(s) have invalid coordinates`
    );
  }

  // Check responder coordinates
  const respondersWithInvalidCoords = responders.filter(
    (r) => !validateCoordinates(r.latitude || 0, r.longitude || 0)
  );
  if (respondersWithInvalidCoords.length > 0) {
    warnings.push(
      `${respondersWithInvalidCoords.length} responder(s) have invalid coordinates`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

// ===========================
// Export Utilities
// ===========================

export const RouteCalculationService = {
  calculateRouteLoopForEvent,
  calculateRouteLoopsForEvents,
  convertRouteLoopsToLeafletFormat,
  validateRouteCalculationSetup,
  formatETA,
  formatDuration,
  findNearestResponder,
  validateCoordinates,
};

export default RouteCalculationService;
