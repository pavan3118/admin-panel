import { supabase } from '../supabase';
import { 
  SOSEvent, 
  Helper, 
  Responder, 
  Hospital, 
  Location,
  SOSEventFilters,
  HelperFilters,
  ResponderFilters,
  SOSEventStats,
  HelperStats,
  ResponderStats,
  EmergencyContact
} from '@/types/sos';

export class APIService {
  /**
   * Helper function to enrich SOS events with user information from users table
   */
  static async enrichEventsWithUserData(events: any[]): Promise<any[]> {
    try {
      if (!events || events.length === 0) return events;

      // Get unique user IDs from events
      const userIds = [...new Set(events.map(event => event.user_id).filter(Boolean))];
      
      if (userIds.length === 0) return events;

      // Fetch user data for all user IDs - select ALL columns from users table
      const { data: users, error: usersError } = await supabase
        .from('users')
        .select('*')
        .in('id', userIds);

      if (usersError) {
        console.warn('⚠️ Error fetching user data:', usersError);
        return events;
      }

      // Create a map of ALL user data for quick lookup - preserve complete user records
      const userMap = new Map();
      (users || []).forEach(user => {
        // Store the complete user object with all fields
        userMap.set(user.id, user);
      });

      // Enrich events with complete user data
      return events.map(event => {
        const userData = userMap.get(event.user_id);
        
        // Extract display-friendly values with fallbacks
        const displayName = userData?.full_name || userData?.name || 
          (userData?.first_name && userData?.last_name 
            ? `${userData.first_name} ${userData.last_name}`.trim()
            : '') || 
          userData?.email?.split('@')[0] || 
          'Unknown User';
        
        // Handle both phone and phone_number fields
        const displayPhone = userData?.phone || userData?.phone_number || null;
        
        return {
          ...event,
          // Use user data from users table, fallback to sos_alerts fields
          user_name: displayName || event.user_name || event.userName || event.user_id || 'Unknown User',
          user_phone: displayPhone || event.user_phone || event.phone || 'N/A',
          user_email: userData?.email || event.user_email || event.email || null,
          // Attach complete user object with ALL fields for full access
          user: userData ? {
            // Core identity fields
            id: userData.id,
            email: userData.email || null,
            full_name: userData.full_name || null,
            first_name: userData.first_name || null,
            last_name: userData.last_name || null,
            name: userData.name || null,
            // Phone fields (handle both phone and phone_number)
            phone: userData.phone || userData.phone_number || null,
            phone_number: userData.phone_number || userData.phone || null,
            // Emergency contact information
            emergency_contact_name: userData.emergency_contact_name || null,
            emergency_contact_phone: userData.emergency_contact_phone || null,
            emergency_contact_relationship: userData.emergency_contact_relationship || null,
            // Role and type
            role: userData.role || null,
            user_type: userData.user_type || null,
            // Personal information
            blood_group: userData.blood_group || null,
            date_of_birth: userData.date_of_birth || null,
            address: userData.address || null,
            emergency_notes: userData.emergency_notes || null,
            // Location
            latitude: userData.latitude || null,
            longitude: userData.longitude || null,
            // Status flags
            is_active: userData.is_active ?? null,
            is_available: userData.is_available ?? null,
            is_verified: userData.is_verified ?? null,
            // Onboarding status
            onboarding_completed: userData.onboarding_completed ?? null,
            personal_info_completed: userData.personal_info_completed ?? null,
            pin_created: userData.pin_created ?? null,
            permissions_granted: userData.permissions_granted ?? null,
            // Preferences and device info
            emergency_preferences: userData.emergency_preferences || null,
            device_info: userData.device_info || null,
            fcm_token: userData.fcm_token || null,
            // Activity tracking
            last_activity: userData.last_activity || null,
            last_active_at: userData.last_active_at || null,
            // Timestamps
            created_at: userData.created_at || null,
            updated_at: userData.updated_at || null,
            // Display-friendly computed fields
            displayName: displayName,
            displayPhone: displayPhone || 'N/A'
          } : undefined
        };
      });
    } catch (error) {
      console.error('❌ Error enriching events with user data:', error);
      return events;
    }
  }

  // SOS Events
  static async getSOSEvents(filters?: SOSEventFilters): Promise<{ events: SOSEvent[]; error: any }> {
    try {
      let query = supabase
        .from('sos_alerts')
        .select('*')
        .order('triggered_at', { ascending: false });

      if (filters?.status?.length) {
        query = query.in('status', filters.status);
      }

      if (filters?.emergency_type?.length) {
        query = query.in('emergency_type', filters.emergency_type);
      }

      if (filters?.priority?.length) {
        query = query.in('priority', filters.priority);
      }

      if (filters?.date_from) {
        query = query.gte('created_at', filters.date_from);
      }

      if (filters?.date_to) {
        query = query.lte('created_at', filters.date_to);
      }

      if (filters?.assigned !== undefined) {
        if (filters.assigned) {
          query = query.not('assigned_helper_id', 'is', null);
        } else {
          query = query.is('assigned_helper_id', null);
        }
      }

      if (filters?.search) {
        query = query.or(`description.ilike.%${filters.search}%,user.name.ilike.%${filters.search}%`);
      }

      const { data: events, error } = await query;

      if (error) {
        console.warn('Error fetching SOS events:', error);
        // Return empty array instead of throwing error
        return { events: [], error };
      }

      // Enrich events with user data from users table
      const enrichedEvents = await this.enrichEventsWithUserData(events || []);

      return { events: enrichedEvents, error: null };
    } catch (error) {
      console.warn('Exception fetching SOS events:', error);
      return { events: [], error };
    }
  }

  static async getSOSEvent(id: string): Promise<{ event: SOSEvent | null; error: any }> {
    try {
      const { data: event, error } = await supabase
        .from('sos_alerts')
        .select('*')
        .eq('id', id)
        .single();

      if (error) throw error;

      // Enrich event with user data from users table
      const enrichedEvents = await this.enrichEventsWithUserData([event]);
      const enrichedEvent = enrichedEvents[0] || event;

      return { event: enrichedEvent, error: null };
    } catch (error) {
      return { event: null, error };
    }
  }

  static async updateSOSEvent(id: string, updates: Partial<SOSEvent>): Promise<{ event: SOSEvent | null; error: any }> {
    try {
      const { data: event, error } = await supabase
        .from('sos_alerts')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      return { event, error: null };
    } catch (error) {
      return { event: null, error };
    }
  }

  static async deleteSOSEvent(id: string): Promise<{ error: any }> {
    try {
      const { error } = await supabase
        .from('sos_alerts')
        .delete()
        .eq('id', id);

      if (error) throw error;

      return { error: null };
    } catch (error) {
      return { error };
    }
  }

  static async getSOSEventStats(): Promise<{ stats: SOSEventStats; error: any }> {
    try {
      const { data: events, error } = await supabase
        .from('sos_alerts')
        .select('*')
        .order('triggered_at', { ascending: false });

      if (error) throw error;

      const stats: SOSEventStats = {
        total: events?.length || 0,
        active: events?.filter(e => e.status === 'active').length || 0,
        assigned: events?.filter(e => e.status === 'assigned').length || 0,
        resolved: events?.filter(e => e.status === 'resolved').length || 0,
        cancelled: events?.filter(e => e.status === 'cancelled').length || 0,
        byType: {
          medical: events?.filter(e => e.emergency_type === 'medical').length || 0,
          fire: events?.filter(e => e.emergency_type === 'fire').length || 0,
          police: events?.filter(e => e.emergency_type === 'police').length || 0,
          accident: events?.filter(e => e.emergency_type === 'accident').length || 0,
          other: events?.filter(e => e.emergency_type === 'other').length || 0,
        },
        byPriority: {
          1: events?.filter(e => e.priority === 1).length || 0,
          2: events?.filter(e => e.priority === 2).length || 0,
          3: events?.filter(e => e.priority === 3).length || 0,
          4: events?.filter(e => e.priority === 4).length || 0,
          5: events?.filter(e => e.priority === 5).length || 0,
        },
        avgResponseTime: 0, // Calculate based on assignment time
        avgResolutionTime: 0, // Calculate based on resolution time
      };

      return { stats, error: null };
    } catch (error) {
      return { 
        stats: {
          total: 0,
          active: 0,
          assigned: 0,
          resolved: 0,
          cancelled: 0,
          byType: { medical: 0, fire: 0, police: 0, accident: 0, other: 0 },
          byPriority: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
          avgResponseTime: 0,
          avgResolutionTime: 0,
        }, 
        error 
      };
    }
  }

  // Helpers
  static async getHelpers(filters?: HelperFilters): Promise<{ helpers: Helper[]; error: any }> {
    try {
      let query = supabase
        .from('users')
        .select('*')
        .eq('user_type', 'helper')
        .order('created_at', { ascending: false });

      if (filters?.status?.length) {
        query = query.in('status', filters.status);
      }

      if (filters?.emergency_types?.length) {
        query = query.overlaps('emergency_types', filters.emergency_types);
      }

      if (filters?.verified !== undefined) {
        query = query.eq('is_verified', filters.verified);
      }

      if (filters?.search) {
        query = query.or(`name.ilike.%${filters.search}%,phone.ilike.%${filters.search}%`);
      }

      const { data: helpers, error } = await query;

      if (error) {
        // Suppress 404 errors for missing tables (table doesn't exist)
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('404')) {
          // Table doesn't exist, return empty array silently
          return { helpers: [], error: null };
        }
        // For other errors, log but still return empty array
        console.warn('Error fetching helpers:', error);
        return { helpers: [], error };
      }

      return { helpers: helpers || [], error: null };
    } catch (error) {
      // Suppress errors for missing tables
      return { helpers: [], error: null };
    }
  }

  static async getHelper(id: string): Promise<{ helper: Helper | null; error: any }> {
    try {
      const { data: helper, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', id)
        .eq('user_type', 'helper')
        .single();

      if (error) throw error;

      return { helper, error: null };
    } catch (error) {
      return { helper: null, error };
    }
  }

  static async updateHelper(id: string, updates: Partial<Helper>): Promise<{ helper: Helper | null; error: any }> {
    try {
      const { data: helper, error } = await supabase
        .from('users')
        .update(updates)
        .eq('id', id)
        .eq('user_type', 'helper')
        .select()
        .single();

      if (error) throw error;

      return { helper, error: null };
    } catch (error) {
      return { helper: null, error };
    }
  }

  static async getHelperStats(): Promise<{ stats: HelperStats; error: any }> {
    try {
      const { data: helpers, error } = await supabase
        .from('users')
        .select('*')
        .eq('user_type', 'helper');

      if (error) {
        // Suppress 404 errors for missing tables
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('404')) {
          return { 
            stats: {
              total: 0,
              available: 0,
              busy: 0,
              offline: 0,
              verified: 0,
              avgRating: 0,
              totalHelps: 0,
            }, 
            error: null 
          };
        }
        throw error;
      }

      const stats: HelperStats = {
        total: helpers?.length || 0,
        available: helpers?.filter(h => h.status === 'available').length || 0,
        busy: helpers?.filter(h => h.status === 'busy').length || 0,
        offline: helpers?.filter(h => h.status === 'offline').length || 0,
        verified: helpers?.filter(h => h.is_verified).length || 0,
        avgRating: helpers?.reduce((sum, h) => sum + h.rating, 0) / (helpers?.length || 1),
        totalHelps: helpers?.reduce((sum, h) => sum + h.total_helps, 0) || 0,
      };

      return { stats, error: null };
    } catch (error) {
      return { 
        stats: {
          total: 0,
          available: 0,
          busy: 0,
          offline: 0,
          verified: 0,
          avgRating: 0,
          totalHelps: 0,
        }, 
        error: null 
      };
    }
  }

  // Responders
  static async getResponders(filters?: ResponderFilters): Promise<{ responders: Responder[]; error: any }> {
    try {
      let query = supabase
        .from('users')
        .select('*')
        .eq('user_type', 'responder')
        .order('created_at', { ascending: false });

      if (filters?.status?.length) {
        query = query.in('status', filters.status);
      }

      if (filters?.emergency_types?.length) {
        query = query.overlaps('emergency_types', filters.emergency_types);
      }

      if (filters?.organization) {
        query = query.eq('organization', filters.organization);
      }

      if (filters?.verified !== undefined) {
        query = query.eq('is_verified', filters.verified);
      }

      if (filters?.search) {
        query = query.or(`name.ilike.%${filters.search}%,phone.ilike.%${filters.search}%,organization.ilike.%${filters.search}%`);
      }

      const { data: responders, error } = await query;

      if (error) {
        // Suppress 404 errors for missing tables (table doesn't exist)
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('404')) {
          // Table doesn't exist, return empty array silently
          return { responders: [], error: null };
        }
        // For other errors, log but still return empty array
        console.warn('Error fetching responders:', error);
        return { responders: [], error };
      }

      return { responders: responders || [], error: null };
    } catch (error) {
      // Suppress errors for missing tables
      return { responders: [], error: null };
    }
  }

  static async getResponderStats(): Promise<{ stats: ResponderStats; error: any }> {
    try {
      const { data: responders, error } = await supabase
        .from('users')
        .select('*')
        .eq('user_type', 'responder');

      if (error) {
        // Suppress 404 errors for missing tables
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('404')) {
          return { 
            stats: {
              total: 0,
              available: 0,
              busy: 0,
              offline: 0,
              verified: 0,
              byOrganization: {},
            }, 
            error: null 
          };
        }
        throw error;
      }

      const byOrganization: Record<string, number> = {};
      responders?.forEach(r => {
        byOrganization[r.organization] = (byOrganization[r.organization] || 0) + 1;
      });

      const stats: ResponderStats = {
        total: responders?.length || 0,
        available: responders?.filter(r => r.status === 'available').length || 0,
        busy: responders?.filter(r => r.status === 'busy').length || 0,
        offline: responders?.filter(r => r.status === 'offline').length || 0,
        verified: responders?.filter(r => r.is_verified).length || 0,
        byOrganization,
      };

      return { stats, error: null };
    } catch (error) {
      return { 
        stats: {
          total: 0,
          available: 0,
          busy: 0,
          offline: 0,
          verified: 0,
          byOrganization: {},
        }, 
        error: null 
      };
    }
  }

  // Hospitals
  static async getHospitals(): Promise<{ hospitals: Hospital[]; error: any }> {
    try {
      const { data: hospitals, error } = await supabase
        .from('emergency_services')
        .select('*')
        .eq('type', 'hospital')
        .order('name', { ascending: true });

      if (error) {
        // Suppress 404 errors for missing tables (table doesn't exist)
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('404')) {
          // Table doesn't exist, return empty array silently
          return { hospitals: [], error: null };
        }
        // For other errors, return empty array
        return { hospitals: [], error };
      }

      return { hospitals: hospitals || [], error: null };
    } catch (error) {
      // Suppress errors for missing tables
      return { hospitals: [], error: null };
    }
  }

  static async createHospital(hospitalData: Omit<Hospital, 'id' | 'created_at' | 'updated_at'>): Promise<{ hospital: Hospital | null; error: any }> {
    try {
      const { data: hospital, error } = await supabase
        .from('emergency_services')
        .insert({ ...hospitalData, type: 'hospital' })
        .select()
        .single();

      if (error) throw error;

      return { hospital, error: null };
    } catch (error) {
      return { hospital: null, error };
    }
  }

  static async updateHospital(id: string, updates: Partial<Hospital>): Promise<{ hospital: Hospital | null; error: any }> {
    try {
      const { data: hospital, error } = await supabase
        .from('emergency_services')
        .update(updates)
        .eq('id', id)
        .eq('type', 'hospital')
        .select()
        .single();

      if (error) throw error;

      return { hospital, error: null };
    } catch (error) {
      return { hospital: null, error };
    }
  }

  static async deleteHospital(id: string): Promise<{ error: any }> {
    try {
      const { error } = await supabase
        .from('emergency_services')
        .delete()
        .eq('id', id)
        .eq('type', 'hospital');

      if (error) throw error;

      return { error: null };
    } catch (error) {
      return { error };
    }
  }

  // Locations
  static async getLocations(): Promise<{ locations: Location[]; error: any }> {
    try {
      const { data: locations, error } = await supabase
        .from('responder_location_history')
        .select('*')
        .order('timestamp', { ascending: false });

      if (error) {
        // Suppress 404 errors for missing tables (table doesn't exist)
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('404')) {
          // Table doesn't exist, return empty array silently
          return { locations: [], error: null };
        }
        // For other errors, return empty array
        return { locations: [], error };
      }

      return { locations: locations || [], error: null };
    } catch (error) {
      // Suppress errors for missing tables
      return { locations: [], error: null };
    }
  }

  // Emergency Contacts
  static async getEmergencyContacts(userId: string): Promise<{ contacts: EmergencyContact[]; error: any }> {
    try {
      const { data: contacts, error } = await supabase
        .from('emergency_contacts')
        .select('*')
        .eq('user_id', userId)
        .order('is_primary', { ascending: false });

      if (error) throw error;

      // Map phone_number to phone for backward compatibility
      const mappedContacts = (contacts || []).map(contact => ({
        ...contact,
        phone: contact.phone_number
      }));

      return { contacts: mappedContacts, error: null };
    } catch (error) {
      return { contacts: [], error };
    }
  }

  // SOS Status History
  static async getSOSStatusHistory(sosEventId: string): Promise<{ history: any[]; error: any }> {
    try {
      const { data: history, error } = await supabase
        .from('sos_status_history')
        .select('*')
        .eq('sos_event_id', sosEventId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      return { history: history || [], error: null };
    } catch (error) {
      return { history: [], error };
    }
  }

  // Admin Feed
  static async getAdminFeed(filters?: { event_type?: string; severity?: string; limit?: number }): Promise<{ feed: any[]; error: any }> {
    try {
      let query = supabase
        .from('admin_feed')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.event_type) {
        query = query.eq('event_type', filters.event_type);
      }

      if (filters?.severity) {
        query = query.eq('severity', filters.severity);
      }

      if (filters?.limit) {
        query = query.limit(filters.limit);
      }

      const { data: feed, error } = await query;

      if (error) throw error;

      return { feed: feed || [], error: null };
    } catch (error) {
      return { feed: [], error };
    }
  }

  // Route calculation using MapMyIndia API
  static async calculateRoute(
    from: [number, number], // [lat, lng]
    to: [number, number]    // [lat, lng]
  ): Promise<{ route: any; error: any }> {
    try {
      // Import MapMyIndia API service
      const { default: MapMyIndiaApiService } = await import('./mapmyindiaApiService');
      
      // Get directions from MapMyIndia API
      const result = await MapMyIndiaApiService.getDirections(
        from,
        to,
        [], // No waypoints
        {
          geometries: 'polyline',
          overview: 'full',
          steps: true,
          withTraffic: true,
          vehicle: 'car'
        }
      );

      if (!result.routes || result.routes.length === 0) {
        throw new Error('No routes found');
      }

      // Use the first route
      const firstRoute = result.routes[0];
      
      // Convert to expected format
      const route = {
        distance: firstRoute.distance, // in meters
        duration: firstRoute.duration, // in seconds
        polyline: firstRoute.geometry?.coordinates || [from, to],
        steps: firstRoute.legs?.flatMap((leg: any) => 
          leg.steps?.map((step: any) => ({
            distance: step.distance || 0,
            duration: step.duration || 0,
            instruction: step.maneuver?.instruction || step.instruction || 'Continue',
            maneuver: {
              type: step.maneuver?.type || 'continue',
              location: step.geometry?.coordinates?.[0] || to,
            },
          })) || []
        ) || [],
        summary: {
          totalDistance: firstRoute.distance,
          totalDuration: firstRoute.duration,
          traffic: 'unknown' as const,
          tolls: false,
          ferries: false,
        },
      };

      return { route, error: null };
    } catch (error: any) {
      console.error('Route calculation error:', error);
      return { route: null, error: error.message || 'Failed to calculate route' };
    }
  }
} 