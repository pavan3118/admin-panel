import { supabase } from '../supabase';
import { 
  SOSEvent, 
  Responder, 
  Hospital, 
  Location,
  SOSEventFilters,
  ResponderFilters,
  SOSEventStats,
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

  // Responders
  static async getResponders(filters?: ResponderFilters): Promise<{ responders: Responder[]; error: any }> {
    try {
      // ✅ FIXED: Use responders table joined with users table (not users table with user_type filter)
      let query = supabase
        .from('responders')
        .select(`
          id,
          user_id,
          organization_name,
          badge_number,
          vehicle_type,
          is_available,
          is_on_duty,
          verification_status,
          rating,
          total_responses,
          created_at,
          updated_at,
          users:user_id (
            id,
            name,
            phone,
            phone_number,
            email,
            full_name,
            first_name,
            last_name,
            avatar_url,
            is_verified,
            is_active,
            status,
            emergency_types,
            organization
          )
        `)
        .order('created_at', { ascending: false });

      // Apply filters
      if (filters?.status?.length) {
        // Filter by verification_status or is_available based on status
        // Map status to responder fields
        const statusMap: Record<string, any> = {
          'available': { is_available: true },
          'busy': { is_available: false },
          'verified': { verification_status: 'verified' },
        };
        // Apply first matching status filter
        const firstStatus = filters.status[0];
        if (statusMap[firstStatus]) {
          Object.entries(statusMap[firstStatus]).forEach(([key, value]) => {
            query = query.eq(key, value);
          });
        }
      }

      if (filters?.emergency_types?.length) {
        // Note: emergency_types might be in users table, but we'll filter after fetch
        // This is a limitation - emergency_types might not be in responders table
      }

      if (filters?.organization) {
        query = query.eq('organization_name', filters.organization);
      }

      if (filters?.verified !== undefined) {
        query = query.eq('verification_status', filters.verified ? 'verified' : 'pending');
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

      // Map to Responder format with user data
      const mappedResponders: Responder[] = (responders || []).map((r: any) => {
        const user = Array.isArray(r.users) ? r.users[0] : r.users;
        return {
          id: r.id,
          user_id: r.user_id,
          name: user?.name || user?.full_name || r.organization_name || 'Unknown',
          phone: user?.phone || user?.phone_number || '',
          organization: r.organization_name || user?.organization || '',
          organization_name: r.organization_name || '',
          badge_number: r.badge_number || '',
          vehicle_type: r.vehicle_type,
          latitude: 0, // Location not included in this query
          longitude: 0,
          status: r.is_available ? 'available' : (r.is_on_duty ? 'busy' : 'offline'),
          emergency_types: user?.emergency_types || [],
          is_verified: r.verification_status === 'verified',
          is_available: r.is_available ?? false,
          is_on_duty: r.is_on_duty ?? false,
          verification_status: r.verification_status || 'pending',
          rating: r.rating || null,
          total_responses: r.total_responses || 0,
          created_at: r.created_at,
          updated_at: r.updated_at,
          user: user?.email || user?.avatar_url ? {
            email: user.email || '',
            avatar_url: user.avatar_url || null,
          } : undefined,
        };
      });

      // Apply search filter if provided
      let filteredResponders = mappedResponders;
      if (filters?.search) {
        const searchLower = filters.search.toLowerCase();
        filteredResponders = mappedResponders.filter(r => 
          r.name?.toLowerCase().includes(searchLower) ||
          r.phone?.toLowerCase().includes(searchLower) ||
          r.organization?.toLowerCase().includes(searchLower) ||
          r.organization_name?.toLowerCase().includes(searchLower)
        );
      }

      // Apply emergency_types filter if provided
      if (filters?.emergency_types?.length) {
        filteredResponders = filteredResponders.filter(r => 
          r.emergency_types?.some(et => filters.emergency_types!.includes(et))
        );
      }

      return { responders: filteredResponders, error: null };
    } catch (error) {
      // Suppress errors for missing tables
      return { responders: [], error: null };
    }
  }

  static async getResponderStats(): Promise<{ stats: ResponderStats; error: any }> {
    try {
      // ✅ FIXED: Use responders table joined with users table
      const { data: responders, error } = await supabase
        .from('responders')
        .select(`
          id,
          user_id,
          organization_name,
          is_available,
          is_on_duty,
          verification_status,
          users:user_id (
            id,
            organization,
            status
          )
        `);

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
      responders?.forEach((r: any) => {
        const orgName = r.organization_name || (Array.isArray(r.users) ? r.users[0]?.organization : r.users?.organization) || 'Unknown';
        byOrganization[orgName] = (byOrganization[orgName] || 0) + 1;
      });

      const stats: ResponderStats = {
        total: responders?.length || 0,
        available: responders?.filter((r: any) => r.is_available === true).length || 0,
        busy: responders?.filter((r: any) => r.is_available === false && r.is_on_duty === true).length || 0,
        offline: responders?.filter((r: any) => r.is_on_duty === false).length || 0,
        verified: responders?.filter((r: any) => r.verification_status === 'verified').length || 0,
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