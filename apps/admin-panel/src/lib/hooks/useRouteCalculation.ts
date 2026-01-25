/**
 * useRouteCalculation Hook
 * React hook for managing route calculations with ETA
 */

import { useState, useCallback } from 'react';
import RouteCalculationService, {
  type RouteLoop,
  type RouteCalculationResult,
  type RouteCalculationOptions,
} from '../services/routeCalculationService';
import type { SOSEvent } from '@/types/sos';
import type { ResponderWithLocation } from '../services/responderDataService';

export interface UseRouteCalculationReturn {
  // State
  isCalculating: boolean;
  routes: any[]; // Leaflet-compatible route format
  routeLoops: RouteLoop[];
  error: string | null;
  stats: RouteCalculationResult['stats'] | null;

  // Methods
  calculateRoutes: (
    events: SOSEvent[],
    adminLocation: { lat: number; lng: number },
    responders: ResponderWithLocation[],
    options?: RouteCalculationOptions
  ) => Promise<void>;
  clearRoutes: () => void;
  resetError: () => void;
}

export function useRouteCalculation(): UseRouteCalculationReturn {
  const [isCalculating, setIsCalculating] = useState(false);
  const [routes, setRoutes] = useState<any[]>([]);
  const [routeLoops, setRouteLoops] = useState<RouteLoop[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<RouteCalculationResult['stats'] | null>(null);

  /**
   * Calculate routes for SOS events
   */
  const calculateRoutes = useCallback(
    async (
      events: SOSEvent[],
      adminLocation: { lat: number; lng: number },
      responders: ResponderWithLocation[],
      options: RouteCalculationOptions = {}
    ) => {
      try {
        setIsCalculating(true);
        setError(null);

        console.log('🔄 Starting route calculation...');
        console.log(`   Events: ${events.length}`);
        console.log(`   Responders: ${responders.length}`);
        console.log(`   Admin Location: (${adminLocation.lat}, ${adminLocation.lng})`);

        // Validate setup
        const validation = RouteCalculationService.validateRouteCalculationSetup(
          events,
          responders
        );

        if (!validation.valid) {
          const errorMsg = validation.errors.join('\n');
          setError(errorMsg);
          console.error('❌ Route calculation validation failed:', errorMsg);
          
          if (validation.warnings.length > 0) {
            console.warn('⚠️ Warnings:', validation.warnings.join('\n'));
          }
          
          return;
        }

        // Show warnings
        if (validation.warnings.length > 0) {
          console.warn('⚠️ Route calculation warnings:', validation.warnings);
        }

        // Add timeout protection (30 seconds)
        const timeoutPromise = new Promise<RouteCalculationResult>((_, reject) => {
          setTimeout(() => {
            reject(new Error('Route calculation timeout after 30 seconds'));
          }, options.timeout || 30000);
        });

        // Calculate routes with timeout
        const calculationPromise = RouteCalculationService.calculateRouteLoopsForEvents(
          events,
          adminLocation,
          responders,
          options
        );

        const result = await Promise.race([calculationPromise, timeoutPromise]);

        // Process results
        if (result.success && result.loops.length > 0) {
          const leafletRoutes = RouteCalculationService.convertRouteLoopsToLeafletFormat(
            result.loops
          );

          setRoutes(leafletRoutes);
          setRouteLoops(result.loops);
          setStats(result.stats);

          console.log('✅ Route calculation successful!');
          console.log(`   Total routes: ${result.stats.totalRoutes}`);
          console.log(`   Successful: ${result.stats.successfulRoutes}`);
          console.log(`   Total distance: ${(result.stats.totalDistance / 1000).toFixed(2)}km`);
        } else {
          const errorMsg =
            result.errors.length > 0
              ? result.errors.map((e) => e.message).join(', ')
              : 'No valid routes calculated';
          setError(errorMsg);
          console.warn('⚠️ Route calculation completed with errors:', errorMsg);
        }
      } catch (err: any) {
        const errorMsg = err.message || 'Route calculation failed';
        setError(errorMsg);
        console.error('❌ Route calculation error:', err);
      } finally {
        setIsCalculating(false);
      }
    },
    []
  );

  /**
   * Clear all routes
   */
  const clearRoutes = useCallback(() => {
    setRoutes([]);
    setRouteLoops([]);
    setStats(null);
    setError(null);
    console.log('🗑️ Routes cleared');
  }, []);

  /**
   * Reset error state
   */
  const resetError = useCallback(() => {
    setError(null);
  }, []);

  return {
    isCalculating,
    routes,
    routeLoops,
    error,
    stats,
    calculateRoutes,
    clearRoutes,
    resetError,
  };
}

export default useRouteCalculation;
