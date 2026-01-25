/**
 * Hook for batched real-time updates
 * Prevents excessive re-renders by batching updates
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import { RealtimeBatcher } from '../services/realtimeBatcher';
import { RealtimeService } from '../services/realtime';

interface UseBatchedRealtimeOptions<T> {
  batcher: RealtimeBatcher<T>;
  initialData?: T[];
  onUpdate?: (updates: { inserts: T[]; updates: T[]; deletes: string[] }) => void;
}

export function useBatchedRealtime<T extends { id: string }>({
  batcher,
  initialData = [],
  onUpdate
}: UseBatchedRealtimeOptions<T>) {
  const [data, setData] = useState<T[]>(initialData);
  const dataRef = useRef<T[]>(initialData);
  const realtimeServiceRef = useRef<RealtimeService | null>(null);

  // Update data ref when data changes
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // Handle batched updates
  const handleBatchedUpdate = useCallback((updates: {
    inserts: T[];
    updates: T[];
    deletes: string[];
  }) => {
    setData(prev => {
      let next = [...prev];

      // Apply deletes
      if (updates.deletes.length > 0) {
        const deleteSet = new Set(updates.deletes);
        next = next.filter(item => !deleteSet.has(item.id));
      }

      // Apply updates
      if (updates.updates.length > 0) {
        const updateMap = new Map(updates.updates.map(item => [item.id, item]));
        next = next.map(item => updateMap.get(item.id) || item);
      }

      // Apply inserts
      if (updates.inserts.length > 0) {
        // Avoid duplicates
        const existingIds = new Set(next.map(item => item.id));
        const newItems = updates.inserts.filter(item => !existingIds.has(item.id));
        next = [...newItems, ...next];
      }

      return next;
    });

    // Call custom update handler if provided
    onUpdate?.(updates);
  }, [onUpdate]);

  // Subscribe to batcher
  useEffect(() => {
    const unsubscribe = batcher.subscribe(handleBatchedUpdate);
    return unsubscribe;
  }, [batcher, handleBatchedUpdate]);

  // Initialize with current batcher state
  useEffect(() => {
    const currentState = batcher.getState();
    if (currentState.length > 0) {
      setData(currentState);
      dataRef.current = currentState;
    }
  }, [batcher]);

  return data;
}

/**
 * Hook for SOS events with batching
 */
export function useBatchedSOSEvents(initialData: any[] = []) {
  return useBatchedRealtime({
    batcher: require('../services/realtimeBatcher').sosEventBatcher,
    initialData
  });
}

/**
 * Hook for helpers with batching
 */
export function useBatchedHelpers(initialData: any[] = []) {
  return useBatchedRealtime({
    batcher: require('../services/realtimeBatcher').helperBatcher,
    initialData
  });
}

/**
 * Hook for responders with batching
 */
export function useBatchedResponders(initialData: any[] = []) {
  return useBatchedRealtime({
    batcher: require('../services/realtimeBatcher').responderBatcher,
    initialData
  });
}
