/**
 * Intelligent Responder Selection Service
 * Uses MapMyIndia Distance Matrix API to find nearest responders
 * with traffic-aware ETA calculations
 */

import MapMyIndiaApiService from './mapmyindiaApiService';
import { Responder } from '@/types/sos';

export interface ResponderRanking {
  responder: Responder;
  eta: number; // seconds
  distance: number; // meters
  rank: number;
}

export interface NearestResponderResult {
  best: ResponderRanking;
  alternatives: ResponderRanking[]; // Top 3 alternatives
  totalAvailable: number;
}

/**
 * Calculate Haversine distance between two points (fallback)
 */
function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // Earth's radius in meters
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // Distance in meters
}

/**
 * Find nearest responder using Distance Matrix API
 * This is the INTELLIGENT feature that ranks responders by actual travel time
 */
export async function findNearestResponder(
  sosLocation: { lat: number; lng: number },
  allResponders: Responder[],
  options: {
    vehicleType?: 'car' | 'ambulance' | 'police' | 'fire';
    withTraffic?: boolean;
    maxAlternatives?: number;
  } = {}
): Promise<NearestResponderResult | null> {
  // Filter available responders
  const availableResponders = allResponders.filter(
    (r) => r.is_available && r.latitude && r.longitude
  );

  if (availableResponders.length === 0) {
    console.warn('⚠️ No available responders found');
    return null;
  }

  console.log(
    `🧠 Finding nearest responder from ${availableResponders.length} available responders`
  );

  try {
    // Prepare origins (all responder locations)
    const origins: [number, number][] = availableResponders.map((r) => [
      r.latitude!,
      r.longitude!,
    ]);
    const destination: [number, number] = [sosLocation.lat, sosLocation.lng];

    // Call Distance Matrix API
    const matrixResult = await MapMyIndiaApiService.getMatrix(
      origins,
      [destination],
      {
        vehicle: options.vehicleType || 'car',
        withTraffic: options.withTraffic ?? true, // Default to traffic-aware
      }
    );

    // Rank responders by ETA
    const rankedResponders: ResponderRanking[] = availableResponders
      .map((responder, idx) => {
        const duration = matrixResult.durations[idx]?.[0] || Infinity;
        const distance = matrixResult.distances[idx]?.[0] || Infinity;

        return {
          responder,
          eta: duration, // seconds
          distance: distance, // meters
          rank: idx + 1,
        };
      })
      .filter((r) => r.eta !== Infinity && r.distance !== Infinity) // Filter out invalid results
      .sort((a, b) => a.eta - b.eta); // Sort by ETA (fastest first)

    if (rankedResponders.length === 0) {
      console.warn('⚠️ Distance Matrix returned no valid results, using fallback');
      return calculateHaversineNearest(sosLocation, availableResponders);
    }

    const maxAlternatives = options.maxAlternatives || 3;
    const result: NearestResponderResult = {
      best: rankedResponders[0],
      alternatives: rankedResponders.slice(1, maxAlternatives + 1),
      totalAvailable: availableResponders.length,
    };

    console.log(
      `✅ Found best responder: ${result.best.responder.organization_name || result.best.responder.id} - ETA: ${Math.round(result.best.eta / 60)} min, Distance: ${(result.best.distance / 1000).toFixed(2)} km`
    );

    return result;
  } catch (error) {
    console.error('❌ Distance Matrix API failed:', error);
    console.log('🔄 Falling back to Haversine distance calculation');
    // Fallback to straight-line distance
    return calculateHaversineNearest(sosLocation, availableResponders);
  }
}

/**
 * Fallback: Calculate nearest using Haversine distance
 */
function calculateHaversineNearest(
  sos: { lat: number; lng: number },
  responders: Responder[]
): NearestResponderResult | null {
  const ranked = responders
    .map((r) => {
      const distance = haversineDistance(
        sos.lat,
        sos.lng,
        r.latitude!,
        r.longitude!
      );
      // Estimate ETA: assume average speed of 30 km/h in city
      const estimatedETA = (distance / 1000 / 30) * 3600; // seconds

      return {
        responder: r,
        eta: estimatedETA,
        distance: distance,
        rank: 0, // Will be set after sorting
      };
    })
    .sort((a, b) => a.distance - b.distance)
    .map((r, idx) => ({ ...r, rank: idx + 1 }));

  if (ranked.length === 0) return null;

  return {
    best: ranked[0],
    alternatives: ranked.slice(1, 4),
    totalAvailable: responders.length,
  };
}

/**
 * Get responder vehicle type for routing
 */
export function getResponderVehicleType(responder: Responder): 'car' | 'ambulance' | 'police' | 'fire' {
  const vehicleType = responder.vehicle_type?.toLowerCase();
  
  if (vehicleType === 'ambulance') return 'ambulance';
  if (vehicleType === 'police') return 'police';
  if (vehicleType === 'fire') return 'fire';
  
  return 'car'; // Default
}
