import { supabase } from '../supabase';
import { RealtimeChannel } from '@supabase/supabase-js';
import { sosEventBatcher, helperBatcher, responderBatcher, hospitalBatcher } from './realtimeBatcher';

interface RealtimeCallbacks {
  onSOSEvent?: (payload: any) => void;
  onHelper?: (payload: any) => void;
  onResponder?: (payload: any) => void;
  onHospital?: (payload: any) => void;
  onMedia?: (payload: any) => void;
  onUser?: (payload: any) => void;
  onLocation?: (payload: any) => void;
}

export class RealtimeService {
  private channels: RealtimeChannel[] = [];
  private callbacks: RealtimeCallbacks = {};
  private specificSubscriptions = new Map<string, RealtimeChannel>();
  private cleanupInterval: NodeJS.Timeout | null = null;
  private isSubscribed = false;

  constructor() {
    // ✅ Auto-cleanup on page unload
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => {
        this.unsubscribe();
      });
    }
  }

  subscribeToAll(callbacks: RealtimeCallbacks) {
    // ✅ Prevent duplicate subscriptions
    if (this.isSubscribed) {
      console.warn('⚠️ Already subscribed, unsubscribing first');
      this.unsubscribe();
    }

    // ✅ Clear old callbacks explicitly
    this.callbacks = {};
    this.callbacks = callbacks;
    this.isSubscribed = true;

    // Subscribe to SOS alerts (correct table name) - WITH BATCHING
    let sosChannel: RealtimeChannel | null = null;
    try {
      sosChannel = supabase
        .channel('sos_alerts_changes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'sos_alerts',
          },
          (payload) => {
            console.log('SOS Alert change:', payload);
            
            // Batch updates instead of immediate callback
            if (payload.eventType === 'INSERT' && payload.new) {
              sosEventBatcher.insert(payload.new);
            } else if (payload.eventType === 'UPDATE' && payload.new) {
              // Get previous state for diff calculation
              const previous = sosEventBatcher.getState().find(e => e.id === payload.new.id);
              sosEventBatcher.update(payload.new, previous);
            } else if (payload.eventType === 'DELETE' && payload.old) {
              sosEventBatcher.delete(payload.old.id);
            }
            
            // Still call callback for immediate UI updates if needed
            this.callbacks.onSOSEvent?.(payload);
          }
        )
        .subscribe((status, err) => {
          if (err) {
            console.error('Error subscribing to SOS alerts:', err);
            // Cleanup on error
            if (sosChannel) {
              supabase.removeChannel(sosChannel);
            }
          }
        });
    } catch (error) {
      console.error('Failed to subscribe to SOS alerts:', error);
      // Ensure cleanup on error
      if (sosChannel) {
        try {
          supabase.removeChannel(sosChannel);
        } catch (cleanupError) {
          console.error('Error cleaning up SOS channel:', cleanupError);
        }
      }
    }

    // Subscribe to helpers (from users table with user_type='helper') - WITH BATCHING
    let helperChannel: RealtimeChannel | null = null;
    try {
      helperChannel = supabase
        .channel('helpers_changes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'users',
            filter: 'user_type=eq.helper',
          },
          (payload) => {
            console.log('Helper change:', payload);
            
            // Batch updates
            if (payload.eventType === 'INSERT' && payload.new) {
              helperBatcher.insert(payload.new);
            } else if (payload.eventType === 'UPDATE' && payload.new) {
              const previous = helperBatcher.getState().find(h => h.id === payload.new.id);
              helperBatcher.update(payload.new, previous);
            } else if (payload.eventType === 'DELETE' && payload.old) {
              helperBatcher.delete(payload.old.id);
            }
            
            this.callbacks.onHelper?.(payload);
          }
        )
        .subscribe((status, err) => {
          if (err) {
            console.error('Error subscribing to helpers:', err);
            if (helperChannel) {
              supabase.removeChannel(helperChannel);
            }
          }
        });
    } catch (error) {
      console.error('Failed to subscribe to helpers:', error);
      if (helperChannel) {
        try {
          supabase.removeChannel(helperChannel);
        } catch (cleanupError) {
          console.error('Error cleaning up helper channel:', cleanupError);
        }
      }
    }

    // Subscribe to responders (from users table with user_type='responder') - WITH BATCHING
    let responderChannel: RealtimeChannel | null = null;
    try {
      responderChannel = supabase
        .channel('responders_changes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'users',
            filter: 'user_type=eq.responder',
          },
          (payload) => {
            console.log('Responder change:', payload);
            
            // Batch updates
            if (payload.eventType === 'INSERT' && payload.new) {
              responderBatcher.insert(payload.new);
            } else if (payload.eventType === 'UPDATE' && payload.new) {
              const previous = responderBatcher.getState().find(r => r.id === payload.new.id);
              responderBatcher.update(payload.new, previous);
            } else if (payload.eventType === 'DELETE' && payload.old) {
              responderBatcher.delete(payload.old.id);
            }
            
            this.callbacks.onResponder?.(payload);
          }
        )
        .subscribe((status, err) => {
          if (err) {
            console.error('Error subscribing to responders:', err);
            if (responderChannel) {
              supabase.removeChannel(responderChannel);
            }
          }
        });
    } catch (error) {
      console.error('Failed to subscribe to responders:', error);
      if (responderChannel) {
        try {
          supabase.removeChannel(responderChannel);
        } catch (cleanupError) {
          console.error('Error cleaning up responder channel:', cleanupError);
        }
      }
    }

    // Subscribe to hospitals (from emergency_services table with type='hospital')
    let hospitalChannel: RealtimeChannel | null = null;
    try {
      hospitalChannel = supabase
        .channel('hospitals_changes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'emergency_services',
            filter: 'type=eq.hospital',
          },
          (payload) => {
            console.log('Hospital change:', payload);
            this.callbacks.onHospital?.(payload);
          }
        )
        .subscribe((status, err) => {
          if (err) {
            console.error('Error subscribing to hospitals:', err);
            if (hospitalChannel) {
              supabase.removeChannel(hospitalChannel);
            }
          }
        });
    } catch (error) {
      console.error('Failed to subscribe to hospitals:', error);
      if (hospitalChannel) {
        try {
          supabase.removeChannel(hospitalChannel);
        } catch (cleanupError) {
          console.error('Error cleaning up hospital channel:', cleanupError);
        }
      }
    }

    // Subscribe to sos_media (correct table name)
    let mediaChannel: RealtimeChannel | null = null;
    try {
      mediaChannel = supabase
        .channel('sos_media_changes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'sos_media',
          },
          (payload) => {
            console.log('SOS Media change:', payload);
            this.callbacks.onMedia?.(payload);
          }
        )
        .subscribe((status, err) => {
          if (err) {
            console.error('Error subscribing to SOS media:', err);
            if (mediaChannel) {
              supabase.removeChannel(mediaChannel);
            }
          }
        });
    } catch (error) {
      console.error('Failed to subscribe to SOS media:', error);
      if (mediaChannel) {
        try {
          supabase.removeChannel(mediaChannel);
        } catch (cleanupError) {
          console.error('Error cleaning up media channel:', cleanupError);
        }
      }
    }

    // Subscribe to users
    let userChannel: RealtimeChannel | null = null;
    try {
      userChannel = supabase
        .channel('users_changes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'users',
          },
          (payload) => {
            console.log('User change:', payload);
            this.callbacks.onUser?.(payload);
          }
        )
        .subscribe((status, err) => {
          if (err) {
            console.error('Error subscribing to users:', err);
            if (userChannel) {
              supabase.removeChannel(userChannel);
            }
          }
        });
    } catch (error) {
      console.error('Failed to subscribe to users:', error);
      if (userChannel) {
        try {
          supabase.removeChannel(userChannel);
        } catch (cleanupError) {
          console.error('Error cleaning up user channel:', cleanupError);
        }
      }
    }

    // Subscribe to locations (from responder_location_history table)
    let locationChannel: RealtimeChannel | null = null;
    try {
      locationChannel = supabase
        .channel('locations_changes')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'responder_location_history',
          },
          (payload) => {
            console.log('Location change:', payload);
            this.callbacks.onLocation?.(payload);
          }
        )
        .subscribe((status, err) => {
          if (err) {
            console.error('Error subscribing to locations:', err);
            if (locationChannel) {
              supabase.removeChannel(locationChannel);
            }
          }
        });
    } catch (error) {
      console.error('Failed to subscribe to locations:', error);
      if (locationChannel) {
        try {
          supabase.removeChannel(locationChannel);
        } catch (cleanupError) {
          console.error('Error cleaning up location channel:', cleanupError);
        }
      }
    }

    // Only add successfully created channels to the array
    this.channels = [
      sosChannel,
      helperChannel,
      responderChannel,
      hospitalChannel,
      mediaChannel,
      userChannel,
      locationChannel,
    ].filter((channel): channel is RealtimeChannel => channel !== null);

    // ✅ Start periodic cleanup
    this.startPeriodicCleanup();

    console.log(`✅ Subscribed to ${this.channels.length} channels`);
  }

  // ✅ Helper function for safe subscription
  private safeSubscribe(
    name: string,
    table: string,
    filter: string | undefined,
    onPayload: (payload: any) => void
  ): RealtimeChannel | null {
    try {
      const channelConfig: any = {
        event: '*',
        schema: 'public',
        table: table,
      };
      
      if (filter) {
        channelConfig.filter = filter;
      }

      const channel = supabase
        .channel(name)
        .on('postgres_changes', channelConfig, onPayload)
        .subscribe((status, err) => {
          if (err) {
            console.error(`❌ Subscription error (${name}):`, err);
            // Remove from tracking on error
            const index = this.channels.indexOf(channel);
            if (index > -1) {
              this.channels.splice(index, 1);
            }
            try {
              supabase.removeChannel(channel);
            } catch (cleanupError) {
              console.error(`Error removing failed channel ${name}:`, cleanupError);
            }
          } else if (status === 'SUBSCRIBED') {
            console.log(`✅ Subscribed to ${name}`);
          }
        });

      return channel;
    } catch (error) {
      console.error(`❌ Failed to subscribe to ${name}:`, error);
      return null;
    }
  }

  // ✅ Periodic cleanup for batcher state
  private startPeriodicCleanup() {
    // Clear any existing interval
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    // Clean up old batcher state every 5 minutes
    this.cleanupInterval = setInterval(() => {
      try {
        // Note: Batcher cleanup is optional - only if removeOlderThan method exists
        // This prevents memory growth in batcher state over time
        // Using type assertions since removeOlderThan may not be in the type definition
        const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
        
        // @ts-ignore - Optional method that may exist at runtime
        if (typeof sosEventBatcher.removeOlderThan === 'function') {
          // @ts-ignore
          sosEventBatcher.removeOlderThan(fiveMinutesAgo);
        }
        // @ts-ignore
        if (typeof helperBatcher.removeOlderThan === 'function') {
          // @ts-ignore
          helperBatcher.removeOlderThan(fiveMinutesAgo);
        }
        // @ts-ignore
        if (typeof responderBatcher.removeOlderThan === 'function') {
          // @ts-ignore
          responderBatcher.removeOlderThan(fiveMinutesAgo);
        }
        // @ts-ignore
        if (typeof hospitalBatcher.removeOlderThan === 'function') {
          // @ts-ignore
          hospitalBatcher.removeOlderThan(fiveMinutesAgo);
        }
        
        console.log('🧹 Cleaned up old batcher state');
      } catch (error) {
        console.error('❌ Error cleaning up batcher state:', error);
      }
    }, 5 * 60 * 1000);
  }

  subscribeToSOSEvents(callback: (payload: any) => void) {
    return this.subscribeSingle('sos_alerts_changes', 'sos_alerts', undefined, callback);
  }

  // ✅ Helper method for single subscriptions with duplicate prevention
  private subscribeSingle(
    channelName: string,
    table: string,
    filter: string | undefined,
    callback: (payload: any) => void
  ): RealtimeChannel {
    // ✅ Check for existing subscription
    const existing = this.channels.find(ch => ch.topic === channelName);
    if (existing) {
      console.warn(`⚠️ Already subscribed to ${channelName}, returning existing channel`);
      return existing;
    }

    const channelConfig: any = {
      event: '*',
      schema: 'public',
      table: table,
    };
    
    if (filter) {
      channelConfig.filter = filter;
    }

    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', channelConfig, callback)
      .subscribe((status, err) => {
        if (err) {
          console.error(`❌ Error subscribing to ${channelName}:`, err);
          const index = this.channels.indexOf(channel);
          if (index > -1) {
            this.channels.splice(index, 1);
          }
          supabase.removeChannel(channel);
        }
      });

    this.channels.push(channel);
    return channel;
  }

  subscribeToHelpers(callback: (payload: any) => void) {
    return this.subscribeSingle('helpers_changes', 'users', 'user_type=eq.helper', callback);
  }

  subscribeToResponders(callback: (payload: any) => void) {
    return this.subscribeSingle('responders_changes', 'users', 'user_type=eq.responder', callback);
  }

  subscribeToHospitals(callback: (payload: any) => void) {
    return this.subscribeSingle('hospitals_changes', 'emergency_services', 'type=eq.hospital', callback);
  }

  subscribeToMedia(callback: (payload: any) => void) {
    return this.subscribeSingle('sos_media_changes', 'sos_media', undefined, callback);
  }

  subscribeToUsers(callback: (payload: any) => void) {
    return this.subscribeSingle('users_changes', 'users', undefined, callback);
  }

  subscribeToLocations(callback: (payload: any) => void) {
    return this.subscribeSingle('locations_changes', 'responder_location_history', undefined, callback);
  }

  // ✅ Subscribe to specific SOS alert with duplicate prevention
  subscribeToSOSEvent(sosEventId: string, callback: (payload: any) => void) {
    const key = `sos_alert_${sosEventId}`;
    
    // ✅ Check if already subscribed
    if (this.specificSubscriptions.has(key)) {
      console.warn(`⚠️ Already subscribed to SOS event ${sosEventId}, unsubscribing old channel`);
      const oldChannel = this.specificSubscriptions.get(key)!;
      supabase.removeChannel(oldChannel);
      this.channels = this.channels.filter(ch => ch !== oldChannel);
    }

    const channel = supabase
      .channel(key)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sos_alerts',
          filter: `id=eq.${sosEventId}`,
        },
        callback
      )
      .subscribe((status, err) => {
        if (err) {
          console.error(`❌ Error subscribing to SOS event ${sosEventId}:`, err);
          this.specificSubscriptions.delete(key);
          const index = this.channels.indexOf(channel);
          if (index > -1) {
            this.channels.splice(index, 1);
          }
          supabase.removeChannel(channel);
        }
      });

    this.specificSubscriptions.set(key, channel);
    this.channels.push(channel);
    return channel;
  }

  // ✅ Subscribe to specific helper with duplicate prevention
  subscribeToHelper(helperId: string, callback: (payload: any) => void) {
    const key = `helper_${helperId}`;
    
    if (this.specificSubscriptions.has(key)) {
      console.warn(`⚠️ Already subscribed to helper ${helperId}`);
      return this.specificSubscriptions.get(key)!;
    }

    const channel = supabase
      .channel(key)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${helperId}`,
        },
        callback
      )
      .subscribe((status, err) => {
        if (err) {
          this.specificSubscriptions.delete(key);
          const index = this.channels.indexOf(channel);
          if (index > -1) {
            this.channels.splice(index, 1);
          }
          supabase.removeChannel(channel);
        }
      });

    this.specificSubscriptions.set(key, channel);
    this.channels.push(channel);
    return channel;
  }

  // ✅ Subscribe to specific responder with duplicate prevention
  subscribeToResponder(responderId: string, callback: (payload: any) => void) {
    const key = `responder_${responderId}`;
    
    if (this.specificSubscriptions.has(key)) {
      console.warn(`⚠️ Already subscribed to responder ${responderId}`);
      return this.specificSubscriptions.get(key)!;
    }

    const channel = supabase
      .channel(key)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${responderId}`,
        },
        callback
      )
      .subscribe((status, err) => {
        if (err) {
          this.specificSubscriptions.delete(key);
          const index = this.channels.indexOf(channel);
          if (index > -1) {
            this.channels.splice(index, 1);
          }
          supabase.removeChannel(channel);
        }
      });

    this.specificSubscriptions.set(key, channel);
    this.channels.push(channel);
    return channel;
  }

  // ✅ Subscribe to specific user with duplicate prevention
  subscribeToUser(userId: string, callback: (payload: any) => void) {
    const key = `user_${userId}`;
    
    if (this.specificSubscriptions.has(key)) {
      console.warn(`⚠️ Already subscribed to user ${userId}`);
      return this.specificSubscriptions.get(key)!;
    }

    const channel = supabase
      .channel(key)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${userId}`,
        },
        callback
      )
      .subscribe((status, err) => {
        if (err) {
          this.specificSubscriptions.delete(key);
          const index = this.channels.indexOf(channel);
          if (index > -1) {
            this.channels.splice(index, 1);
          }
          supabase.removeChannel(channel);
        }
      });

    this.specificSubscriptions.set(key, channel);
    this.channels.push(channel);
    return channel;
  }

  // ✅ Subscribe to user locations with duplicate prevention
  subscribeToUserLocations(userId: string, callback: (payload: any) => void) {
    const key = `user_locations_${userId}`;
    
    if (this.specificSubscriptions.has(key)) {
      console.warn(`⚠️ Already subscribed to user locations ${userId}`);
      return this.specificSubscriptions.get(key)!;
    }

    const channel = supabase
      .channel(key)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${userId}`,
        },
        callback
      )
      .subscribe((status, err) => {
        if (err) {
          this.specificSubscriptions.delete(key);
          const index = this.channels.indexOf(channel);
          if (index > -1) {
            this.channels.splice(index, 1);
          }
          supabase.removeChannel(channel);
        }
      });

    this.specificSubscriptions.set(key, channel);
    this.channels.push(channel);
    return channel;
  }

  // ✅ Subscribe to media for specific SOS alert with duplicate prevention
  subscribeToSOSEventMedia(sosEventId: string, callback: (payload: any) => void) {
    const key = `sos_alert_media_${sosEventId}`;
    
    if (this.specificSubscriptions.has(key)) {
      console.warn(`⚠️ Already subscribed to SOS event media ${sosEventId}`);
      return this.specificSubscriptions.get(key)!;
    }

    const channel = supabase
      .channel(key)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sos_media',
          filter: `sos_alert_id=eq.${sosEventId}`,
        },
        callback
      )
      .subscribe((status, err) => {
        if (err) {
          this.specificSubscriptions.delete(key);
          const index = this.channels.indexOf(channel);
          if (index > -1) {
            this.channels.splice(index, 1);
          }
          supabase.removeChannel(channel);
        }
      });

    this.specificSubscriptions.set(key, channel);
    this.channels.push(channel);
    return channel;
  }

  // ✅ Complete cleanup with batcher state clearing
  unsubscribe() {
    console.log('🧹 Unsubscribing from all channels...');

    // ✅ Stop periodic cleanup
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    // Unsubscribe from all channels
    this.channels.forEach(channel => {
      try {
        supabase.removeChannel(channel);
      } catch (error) {
        console.error('Error removing channel:', error);
      }
    });
    this.channels = [];

    // ✅ Clear specific subscriptions
    this.specificSubscriptions.clear();

    // ✅ Clear callbacks
    this.callbacks = {};

    // ✅ Clear flag
    this.isSubscribed = false;

    // ✅ Clear batcher state
    try {
      if (typeof sosEventBatcher.clear === 'function') {
        sosEventBatcher.clear();
      }
      if (typeof helperBatcher.clear === 'function') {
        helperBatcher.clear();
      }
      if (typeof responderBatcher.clear === 'function') {
        responderBatcher.clear();
      }
      if (typeof hospitalBatcher.clear === 'function') {
        hospitalBatcher.clear();
      }
    } catch (error) {
      console.error('Error clearing batcher state:', error);
    }

    console.log('✅ All subscriptions cleared');
  }

  // ✅ Unsubscribe from specific channel
  unsubscribeFromChannel(channel: RealtimeChannel) {
    try {
      supabase.removeChannel(channel);
      this.channels = this.channels.filter(ch => ch !== channel);
      
      // ✅ Remove from specific subscriptions if present
      for (const [key, ch] of this.specificSubscriptions.entries()) {
        if (ch === channel) {
          this.specificSubscriptions.delete(key);
          break;
        }
      }
    } catch (error) {
      console.error('Error unsubscribing from channel:', error);
    }
  }

  // ✅ Get connection status with detailed info
  getConnectionStatus() {
    return {
      connected: this.channels.length > 0,
      channelCount: this.channels.length,
      specificSubscriptions: this.specificSubscriptions.size,
      isSubscribed: this.isSubscribed,
    };
  }

  // Send message to specific channel (for admin notifications)
  sendMessage(channelName: string, message: any) {
    const channel = supabase.channel(channelName);
    return channel.send({
      type: 'broadcast',
      event: 'admin_message',
      payload: message,
    });
  }

  // ✅ Subscribe to admin messages with duplicate prevention
  subscribeToAdminMessages(callback: (message: any) => void) {
    return this.subscribeSingle('admin_messages', 'admin_messages', undefined, callback);
  }
} 