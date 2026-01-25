/**
 * Search Utilities
 * ETA calculation and search result ranking utilities
 */

import MapMyIndiaApiService from '@/lib/services/mapmyindiaApiService';
import { SearchResult } from '@/components/map/MapSearch';

export interface ETACalculation {
  distance: number; // in meters
  duration: number; // in seconds
  eta: string; // formatted ETA (e.g., "15 min", "1 hr 20 min")
  etaDate?: Date; // actual ETA datetime
}

/**
 * Calculate ETA from origin to destination using route service
 */
export async function calculateETA(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  options: {
    withTraffic?: boolean;
    fallbackToDistance?: boolean;
  } = {}
): Promise<ETACalculation | null> {
  try {
    // Use MapMyIndia API to calculate route and ETA
    const routeResult = await MapMyIndiaApiService.getDirections(
      [origin.lat, origin.lng],
      [destination.lat, destination.lng],
      [], // no waypoints
      {
        steps: false,
        geometries: 'polyline',
        withTraffic: options.withTraffic ?? true,
        alternatives: false,
        overview: 'full',
        vehicle: 'car'
      }
    );

    if (!routeResult.routes || routeResult.routes.length === 0) {
      // Fallback to distance-based estimation if no route found
      if (options.fallbackToDistance !== false) {
        return calculateETAFromDistance(origin, destination);
      }
      return null;
    }

    const route = routeResult.routes[0];
    const distance = route.distance || 0; // in meters
    const duration = route.duration || 0; // in seconds

    // Calculate ETA datetime
    const now = new Date();
    const etaDate = new Date(now.getTime() + duration * 1000);

    // Format ETA string
    const etaString = formatETA(duration);

    return {
      distance,
      duration,
      eta: etaString,
      etaDate
    };
  } catch (error) {
    console.warn('ETA calculation failed:', error);
    // Fallback to distance-based estimation
    if (options.fallbackToDistance !== false) {
      return calculateETAFromDistance(origin, destination);
    }
    return null;
  }
}

/**
 * Calculate approximate ETA from distance (fallback method)
 */
function calculateETAFromDistance(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): ETACalculation {
  // Calculate distance using Haversine formula
  const R = 6371000; // Earth's radius in meters
  const dLat = (destination.lat - origin.lat) * Math.PI / 180;
  const dLng = (destination.lng - origin.lng) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(origin.lat * Math.PI / 180) * Math.cos(destination.lat * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c; // in meters

  // Estimate duration assuming average speed of 40 km/h (11.11 m/s) in city
  // For longer distances, assume highway speed of 80 km/h (22.22 m/s)
  const avgCitySpeed = 11.11; // m/s
  const avgHighwaySpeed = 22.22; // m/s
  const distanceKm = distance / 1000;
  
  // Use city speed for distances < 10km, highway for longer
  const avgSpeed = distanceKm < 10 ? avgCitySpeed : avgHighwaySpeed;
  const duration = Math.round(distance / avgSpeed); // in seconds

  const etaDate = new Date(Date.now() + duration * 1000);
  const etaString = formatETA(duration);

  return {
    distance,
    duration,
    eta: etaString,
    etaDate
  };
}

/**
 * Format duration as human-readable ETA string
 */
function formatETA(durationSeconds: number): string {
  const hours = Math.floor(durationSeconds / 3600);
  const minutes = Math.floor((durationSeconds % 3600) / 60);
  const seconds = durationSeconds % 60;

  if (hours > 0) {
    return `${hours} hr ${minutes > 0 ? minutes + ' min' : ''}`.trim();
  } else if (minutes > 0) {
    return `${minutes} min${seconds > 0 ? ' ' + seconds + ' sec' : ''}`.trim();
  } else {
    return `${seconds} sec`;
  }
}

/**
 * Calculate ETAs for multiple search results in parallel (with batching to avoid API limits)
 */
export async function calculateETAsForResults(
  origin: { lat: number; lng: number },
  results: SearchResult[],
  options: {
    maxConcurrent?: number;
    withTraffic?: boolean;
  } = {}
): Promise<Map<string, ETACalculation>> {
  const maxConcurrent = options.maxConcurrent || 3; // Limit concurrent requests
  const etaMap = new Map<string, ETACalculation>();

  // Process results in batches to avoid overwhelming the API
  for (let i = 0; i < results.length; i += maxConcurrent) {
    const batch = results.slice(i, i + maxConcurrent);
    
    const batchPromises = batch.map(async (result) => {
      const eta = await calculateETA(
        origin,
        { lat: result.latitude, lng: result.longitude },
        { withTraffic: options.withTraffic, fallbackToDistance: true }
      );
      return { id: result.id, eta };
    });

    const batchResults = await Promise.allSettled(batchPromises);
    
    batchResults.forEach((result, index) => {
      if (result.status === 'fulfilled' && result.value.eta) {
        etaMap.set(result.value.id, result.value.eta);
      }
    });

    // Small delay between batches to avoid rate limiting
    if (i + maxConcurrent < results.length) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  return etaMap;
}

/**
 * Ranking score interface
 */
interface RankingScore {
  relevance: number; // 0-100 (how well query matches)
  distance: number; // 0-100 (closer = higher, normalized)
  type: number; // 0-100 (type preference weight)
  eta?: number; // 0-100 (shorter ETA = higher, normalized, optional)
  total: number; // weighted total score
}

/**
 * Rank search results based on relevance, distance, type, and ETA
 */
export function rankSearchResults(
  results: SearchResult[],
  query: string,
  origin?: { lat: number; lng: number },
  etaMap?: Map<string, ETACalculation>,
  options: {
    relevanceWeight?: number;
    distanceWeight?: number;
    typeWeight?: number;
    etaWeight?: number;
    typePreferences?: { [key: string]: number }; // type -> score (0-100)
  } = {}
): SearchResult[] {
  const {
    relevanceWeight = 40,
    distanceWeight = 25,
    typeWeight = 15,
    etaWeight = 20,
    typePreferences = {
      marker: 100, // Markers get highest preference
      location: 80, // Locations get medium-high preference
      poi: 60 // POIs get medium preference
    }
  } = options;

  // Normalize weights to ensure they sum to 100
  const totalWeight = relevanceWeight + distanceWeight + typeWeight + (etaMap ? etaWeight : 0);
  const normalizedRelevanceWeight = (relevanceWeight / totalWeight) * 100;
  const normalizedDistanceWeight = (distanceWeight / totalWeight) * 100;
  const normalizedTypeWeight = (typeWeight / totalWeight) * 100;
  const normalizedEtaWeight = etaMap ? (etaWeight / totalWeight) * 100 : 0;

  // Calculate scores for each result
  const scoredResults = results.map(result => {
    const score: RankingScore = {
      relevance: calculateRelevanceScore(result, query),
      distance: calculateDistanceScore(result, origin),
      type: typePreferences[result.type] || 50,
      total: 0
    };

    // Add ETA score if available
    if (etaMap && etaMap.has(result.id)) {
      const eta = etaMap.get(result.id)!;
      score.eta = calculateETAScore(eta, results, etaMap);
    }

    // Calculate weighted total
    score.total =
      score.relevance * normalizedRelevanceWeight +
      score.distance * normalizedDistanceWeight +
      score.type * normalizedTypeWeight +
      (score.eta || 0) * normalizedEtaWeight;

    return { result, score };
  });

  // Sort by total score (descending) and return results
  return scoredResults
    .sort((a, b) => b.score.total - a.score.total)
    .map(item => item.result);
}

/**
 * Calculate relevance score (0-100) based on how well the query matches
 */
function calculateRelevanceScore(result: SearchResult, query: string): number {
  const queryLower = query.toLowerCase().trim();
  if (!queryLower) return 50; // Neutral score if no query

  let score = 0;
  let matches = 0;

  // Exact name match (highest score)
  if (result.name.toLowerCase() === queryLower) {
    score += 50;
    matches++;
  }
  // Starts with query
  else if (result.name.toLowerCase().startsWith(queryLower)) {
    score += 40;
    matches++;
  }
  // Contains query
  else if (result.name.toLowerCase().includes(queryLower)) {
    score += 30;
    matches++;
  }

  // Address match
  if (result.address) {
    const addressLower = result.address.toLowerCase();
    if (addressLower === queryLower) {
      score += 30;
      matches++;
    } else if (addressLower.includes(queryLower)) {
      score += 20;
      matches++;
    }
  }

  // Category match (for POIs)
  if (result.category && result.category.toLowerCase().includes(queryLower)) {
    score += 25;
    matches++;
  }

  // Type match
  if (result.type.toLowerCase().includes(queryLower)) {
    score += 15;
    matches++;
  }

  // Normalize to 0-100 range (cap at 100)
  return Math.min(score, 100);
}

/**
 * Calculate distance score (0-100) - closer = higher score
 */
function calculateDistanceScore(
  result: SearchResult,
  origin?: { lat: number; lng: number }
): number {
  if (!origin || result.distance === undefined) {
    return 50; // Neutral score if no distance data
  }

  // Normalize distance to 0-100 score
  // Use logarithmic scaling for better distribution
  // Closer results get higher scores
  const maxDistance = 50000; // 50km (scores below this)
  const distance = result.distance * 1000; // convert km to meters

  if (distance <= 0) return 100;
  if (distance >= maxDistance) return 0;

  // Logarithmic scaling: score decreases logarithmically with distance
  const normalized = Math.log10(distance / 10 + 1) / Math.log10(maxDistance / 10 + 1);
  return Math.round((1 - normalized) * 100);
}

/**
 * Calculate ETA score (0-100) - shorter ETA = higher score
 */
function calculateETAScore(
  eta: ETACalculation,
  allResults: SearchResult[],
  etaMap: Map<string, ETACalculation>
): number {
  // Find min and max durations for normalization
  const durations = Array.from(etaMap.values()).map(e => e.duration);
  const minDuration = Math.min(...durations);
  const maxDuration = Math.max(...durations);

  if (maxDuration === minDuration) return 50; // All same, neutral score

  // Normalize: shorter duration = higher score
  const normalized = (maxDuration - eta.duration) / (maxDuration - minDuration);
  return Math.round(normalized * 100);
}

/**
 * Enhanced search result with ranking information
 */
export interface RankedSearchResult extends SearchResult {
  rankingScore?: number;
  eta?: ETACalculation;
}
