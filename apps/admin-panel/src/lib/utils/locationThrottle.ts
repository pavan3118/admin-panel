/**
 * Location Update Throttling Utility
 * Prevents excessive API calls by throttling location updates
 * Updates are allowed if:
 * 1. Enough time has passed (default 8 seconds)
 * 2. Significant movement detected (>100m)
 */

/**
 * Calculate Haversine distance between two points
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

interface LocationUpdate {
  location: { lat: number; lng: number };
  timestamp: number;
}

/**
 * Location Throttle Class
 * Manages throttling for location updates per entity (responder, user, etc.)
 */
export class LocationThrottle {
  private interval: number; // milliseconds
  private lastUpdate: Map<string, LocationUpdate>;
  private movementThreshold: number; // meters

  constructor(
    interval: number = 8000, // 8 seconds default
    movementThreshold: number = 100 // 100 meters
  ) {
    this.interval = interval;
    this.movementThreshold = movementThreshold;
    this.lastUpdate = new Map();
  }

  /**
   * Check if location update should be processed
   * @param entityId - Unique identifier (responder ID, user ID, etc.)
   * @param newLocation - New location coordinates
   * @returns true if update should be processed, false if throttled
   */
  shouldUpdate(
    entityId: string,
    newLocation: { lat: number; lng: number }
  ): boolean {
    const last = this.lastUpdate.get(entityId);
    const now = Date.now();

    // First update for this entity
    if (!last) {
      this.lastUpdate.set(entityId, {
        location: newLocation,
        timestamp: now,
      });
      return true;
    }

    // Check time-based throttling
    const timeSinceLastUpdate = now - last.timestamp;
    if (timeSinceLastUpdate >= this.interval) {
      this.lastUpdate.set(entityId, {
        location: newLocation,
        timestamp: now,
      });
      return true;
    }

    // Check movement-based update (significant movement overrides time throttle)
    const moved = haversineDistance(
      last.location.lat,
      last.location.lng,
      newLocation.lat,
      newLocation.lng
    );

    if (moved > this.movementThreshold) {
      this.lastUpdate.set(entityId, {
        location: newLocation,
        timestamp: now,
      });
      console.log(
        `📍 Significant movement detected (${Math.round(moved)}m) for ${entityId}, allowing update`
      );
      return true;
    }

    // Update throttled
    return false;
  }

  /**
   * Force update (bypass throttling)
   */
  forceUpdate(
    entityId: string,
    location: { lat: number; lng: number }
  ): void {
    this.lastUpdate.set(entityId, {
      location,
      timestamp: Date.now(),
    });
  }

  /**
   * Clear all throttled updates
   */
  clear(): void {
    this.lastUpdate.clear();
  }

  /**
   * Remove specific entity from throttle tracking
   */
  remove(entityId: string): void {
    this.lastUpdate.delete(entityId);
  }

  /**
   * Get last known location for an entity
   */
  getLastLocation(entityId: string): { lat: number; lng: number } | null {
    const last = this.lastUpdate.get(entityId);
    return last ? last.location : null;
  }
}

// Export singleton instance for global use
export const globalLocationThrottle = new LocationThrottle(8000, 100);
