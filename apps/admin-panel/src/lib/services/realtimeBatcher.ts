/**
 * Real-time Update Batcher
 * Batches real-time updates to prevent excessive re-renders
 * Implements 100-300ms batching window with diff updates
 */

interface BatchedUpdate<T> {
  inserts: T[];
  updates: Map<string, T>;
  deletes: Set<string>;
  timestamp: number;
}

type UpdateCallback<T> = (updates: {
  inserts: T[];
  updates: T[];
  deletes: string[];
}) => void;

export class RealtimeBatcher<T extends { id: string }> {
  private batchWindow: number;
  private batchTimeout: NodeJS.Timeout | null = null;
  private pendingUpdates: BatchedUpdate<T> = {
    inserts: [],
    updates: new Map(),
    deletes: new Set(),
    timestamp: Date.now()
  };
  private callbacks: Set<UpdateCallback<T>> = new Set();
  private lastState: Map<string, T> = new Map();

  constructor(batchWindow: number = 200) {
    this.batchWindow = batchWindow;
  }

  /**
   * Add an insert operation to the batch
   */
  insert(item: T): void {
    this.pendingUpdates.inserts.push(item);
    this.lastState.set(item.id, item);
    this.scheduleFlush();
  }

  /**
   * Add an update operation to the batch (only sends diff)
   */
  update(item: T, previousItem?: T): void {
    // Only include changed fields (diff)
    if (previousItem) {
      const diff = this.calculateDiff(previousItem, item);
      if (Object.keys(diff).length > 0) {
        this.pendingUpdates.updates.set(item.id, { ...previousItem, ...diff } as T);
        this.lastState.set(item.id, item);
      }
    } else {
      this.pendingUpdates.updates.set(item.id, item);
      this.lastState.set(item.id, item);
    }
    this.scheduleFlush();
  }

  /**
   * Add a delete operation to the batch
   */
  delete(id: string): void {
    this.pendingUpdates.deletes.add(id);
    this.lastState.delete(id);
    this.scheduleFlush();
  }

  /**
   * Calculate diff between two objects
   */
  private calculateDiff(prev: T, curr: T): Partial<T> {
    const diff: Partial<T> = {};
    for (const key in curr) {
      if (prev[key] !== curr[key]) {
        diff[key] = curr[key];
      }
    }
    return diff;
  }

  /**
   * Schedule a flush of pending updates
   */
  private scheduleFlush(): void {
    if (this.batchTimeout) {
      return; // Already scheduled
    }

    this.batchTimeout = setTimeout(() => {
      this.flush();
    }, this.batchWindow);
  }

  /**
   * Flush pending updates immediately
   */
  flush(): void {
    if (this.batchTimeout) {
      clearTimeout(this.batchTimeout);
      this.batchTimeout = null;
    }

    const hasUpdates =
      this.pendingUpdates.inserts.length > 0 ||
      this.pendingUpdates.updates.size > 0 ||
      this.pendingUpdates.deletes.size > 0;

    if (!hasUpdates) {
      return;
    }

    const updates = {
      inserts: [...this.pendingUpdates.inserts],
      updates: Array.from(this.pendingUpdates.updates.values()),
      deletes: Array.from(this.pendingUpdates.deletes)
    };

    // Notify all callbacks
    this.callbacks.forEach(callback => {
      try {
        callback(updates);
      } catch (error) {
        console.error('Error in batcher callback:', error);
      }
    });

    // Reset pending updates
    this.pendingUpdates = {
      inserts: [],
      updates: new Map(),
      deletes: new Set(),
      timestamp: Date.now()
    };
  }

  /**
   * Subscribe to batched updates
   */
  subscribe(callback: UpdateCallback<T>): () => void {
    this.callbacks.add(callback);
    return () => {
      this.callbacks.delete(callback);
    };
  }

  /**
   * Get current state
   */
  getState(): T[] {
    return Array.from(this.lastState.values());
  }

  /**
   * Clear all state
   */
  clear(): void {
    this.flush();
    this.lastState.clear();
    this.pendingUpdates = {
      inserts: [],
      updates: new Map(),
      deletes: new Set(),
      timestamp: Date.now()
    };
  }
}

/**
 * Global batchers for different entity types
 */
export const sosEventBatcher = new RealtimeBatcher<any>(200);
export const helperBatcher = new RealtimeBatcher<any>(200);
export const responderBatcher = new RealtimeBatcher<any>(200);
export const hospitalBatcher = new RealtimeBatcher<any>(200);
