/**
 * Nearby POI (Points of Interest) Discovery Service
 * Fetches hospitals, police stations, and fire stations near SOS location
 * Uses MapMyIndia Nearby Places API with smart caching
 */

import MapMyIndiaApiService from './mapmyindiaApiService';

export interface EmergencyPOI {
  id: string;
  name: string;
  type: 'hospital' | 'police' | 'fire';
  location: [number, number]; // [lat, lng]
  distance: number; // meters
  address?: string;
  phone?: string;
}

interface POICacheEntry {
  pois: EmergencyPOI[];
  timestamp: number;
}

// Cache for POI results (10 minute TTL)
const poiCache = new Map<string, POICacheEntry>();
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

/**
 * Get cache key for a location (rounded to ~100m precision)
 */
function getCacheKey(location: { lat: number; lng: number }): string {
  // Round to ~100m precision (0.001 degrees ≈ 111m)
  const roundedLat = Math.round(location.lat * 1000) / 1000;
  const roundedLng = Math.round(location.lng * 1000) / 1000;
  return `${roundedLat},${roundedLng}`;
}

/**
 * Fetch nearby emergency POIs (hospitals, police, fire stations)
 */
export async function fetchNearbyEmergencyPOIs(
  sosLocation: { lat: number; lng: number },
  radius: number = 5000 // meters, default 5km
): Promise<EmergencyPOI[]> {
  const cacheKey = getCacheKey(sosLocation);

  // Check cache
  const cached = poiCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log(`✅ Using cached POIs for location ${cacheKey}`);
    return cached.pois;
  }

  console.log(`🔍 Fetching nearby emergency POIs within ${radius / 1000}km of SOS location`);

  const allPOIs: EmergencyPOI[] = [];

  // MapMyIndia category codes for emergency services
  const categories = [
    { type: 'hospital' as const, keywords: 'hospital,medical,clinic' },
    { type: 'police' as const, keywords: 'police,station' },
    { type: 'fire' as const, keywords: 'fire,station' },
  ];

  // Fetch POIs for each category
  for (const category of categories) {
    try {
      // Use geocoding API to search for nearby places
      const results = await MapMyIndiaApiService.searchPlaces(
        category.keywords,
        [sosLocation.lat, sosLocation.lng],
        {
          category: category.type,
          radius: radius,
          limit: 10,
        }
      );

      // Convert results to EmergencyPOI format
      const pois: EmergencyPOI[] = results
        .map((result, idx): EmergencyPOI | null => {
          const distance = calculateDistance(
            sosLocation.lat,
            sosLocation.lng,
            result.latitude,
            result.longitude
          );

          // Filter by radius
          if (distance > radius) return null;

          // Explicitly create tuple for location
          const location: [number, number] = [result.latitude, result.longitude];
          
          const poi: EmergencyPOI = {
            id: `poi-${category.type}-${result.place_id || idx}`,
            name: result.placeName || 'Unknown',
            type: category.type,
            location: location,
            distance: distance,
            address: result.placeAddress || undefined, // Make optional
          };
          
          return poi;
        })
        .filter((poi): poi is EmergencyPOI => poi !== null);

      allPOIs.push(...pois);
    } catch (error) {
      console.error(`❌ Failed to fetch ${category.type} POIs:`, error);
      // Continue with other categories
    }
  }

  // Sort by distance
  const sorted = allPOIs.sort((a, b) => a.distance - b.distance);

  // Cache results
  poiCache.set(cacheKey, {
    pois: sorted,
    timestamp: Date.now(),
  });

  // Clean up old cache entries (older than 1 hour)
  const oneHourAgo = Date.now() - 60 * 60 * 1000;
  for (const [key, entry] of poiCache.entries()) {
    if (entry.timestamp < oneHourAgo) {
      poiCache.delete(key);
    }
  }

  console.log(`✅ Found ${sorted.length} emergency POIs near SOS location`);

  return sorted;
}

/**
 * Calculate distance between two points (Haversine)
 */
function calculateDistance(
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
 * Clear POI cache (useful for testing or forced refresh)
 */
export function clearPOICache(): void {
  poiCache.clear();
  console.log('🗑️ POI cache cleared');
}
