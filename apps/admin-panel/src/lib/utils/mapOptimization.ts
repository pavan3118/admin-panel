/**
 * Map Optimization Utilities
 * Helper functions for optimizing map rendering performance
 */

import { MapMarker } from '@/types/map';

export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/**
 * Filter markers by visible bounds
 * Only returns markers within the visible map bounds
 */
export function filterMarkersByBounds(
  markers: MapMarker[],
  bounds: MapBounds
): MapMarker[] {
  return markers.filter(marker => {
    return (
      marker.latitude >= bounds.south &&
      marker.latitude <= bounds.north &&
      marker.longitude >= bounds.west &&
      marker.longitude <= bounds.east
    );
  });
}

/**
 * Limit markers per viewport
 * Prevents rendering too many markers at once
 */
export function limitMarkersPerViewport(
  markers: MapMarker[],
  maxCount: number = 500
): MapMarker[] {
  if (markers.length <= maxCount) {
    return markers;
  }

  // Prioritize SOS markers, then by type
  const prioritized = markers.sort((a, b) => {
    if (a.type === 'sos' && b.type !== 'sos') return -1;
    if (a.type !== 'sos' && b.type === 'sos') return 1;
    return 0;
  });

  return prioritized.slice(0, maxCount);
}

/**
 * Calculate distance between two coordinates (Haversine formula)
 * Returns distance in meters
 */
export function calculateDistance(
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

  return R * c;
}

/**
 * Cluster markers by proximity
 * Groups nearby markers together
 */
export function clusterMarkers(
  markers: MapMarker[],
  clusterDistance: number = 50 // meters
): Array<{ center: MapMarker; markers: MapMarker[] }> {
  const clusters: Array<{ center: MapMarker; markers: MapMarker[] }> = [];
  const processed = new Set<string>();

  markers.forEach(marker => {
    if (processed.has(marker.id)) return;

    const cluster: MapMarker[] = [marker];
    processed.add(marker.id);

    markers.forEach(otherMarker => {
      if (processed.has(otherMarker.id)) return;

      const distance = calculateDistance(
        marker.latitude,
        marker.longitude,
        otherMarker.latitude,
        otherMarker.longitude
      );

      if (distance <= clusterDistance) {
        cluster.push(otherMarker);
        processed.add(otherMarker.id);
      }
    });

    clusters.push({
      center: marker, // Use first marker as cluster center
      markers: cluster
    });
  });

  return clusters;
}

/**
 * Optimize markers for rendering
 * Combines bounds filtering, limiting, and clustering
 */
export function optimizeMarkersForRendering(
  markers: MapMarker[],
  bounds: MapBounds,
  options: {
    maxMarkers?: number;
    clusterDistance?: number;
    enableClustering?: boolean;
  } = {}
): MapMarker[] {
  const {
    maxMarkers = 500,
    clusterDistance = 50,
    enableClustering = false
  } = options;

  // Step 1: Filter by bounds
  let filtered = filterMarkersByBounds(markers, bounds);

  // Step 2: Limit count
  filtered = limitMarkersPerViewport(filtered, maxMarkers);

  // Step 3: Clustering (if enabled)
  if (enableClustering && filtered.length > 100) {
    const clusters = clusterMarkers(filtered, clusterDistance);
    // Return cluster centers
    return clusters.map(cluster => cluster.center);
  }

  return filtered;
}
