/**
 * Responder Data Service
 * Fetches responder data from responders and live_locations tables
 * Based on schema: responders table + live_locations table (role='responder')
 */

import { supabase } from '../supabase';

export interface ResponderLiveLocation {
  user_id: string;
  lat: number;
  lng: number;
  updated_at: string;
  accuracy?: number;
  speed?: number;
  heading?: number;
}

export interface ResponderProfile {
  id: string;
  user_id: string;
  organization_name?: string;
  badge_number?: string;
  vehicle_type?: 'ambulance' | 'police' | 'fire' | 'other';
  is_available: boolean;
  is_on_duty: boolean;
  verification_status: 'pending' | 'verified' | 'rejected';
  rating?: number;
  total_responses?: number;
  created_at?: string;
  updated_at?: string;
  // User data from users table
  name?: string;
  phone?: string;
  phone_number?: string;
  email?: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  avatar_url?: string;
  is_verified?: boolean;
  is_active?: boolean;
}

export interface ResponderWithLocation extends ResponderProfile {
  latitude: number;
  longitude: number;
  location_updated_at: string;
  accuracy?: number;
  speed?: number;
  heading?: number;
}

/**
 * Get responder live locations from live_locations table
 * Filters by role = 'responder' and recent updates (last 30 minutes)
 */
export async function getResponderLiveLocations(): Promise<{
  data: ResponderLiveLocation[];
  error: any;
}> {
  try {
    const thirtyMinutesAgo = new Date();
    thirtyMinutesAgo.setMinutes(thirtyMinutesAgo.getMinutes() - 30);

    const { data, error } = await supabase
      .from('live_locations')
      .select('user_id, lat, lng, accuracy, speed, heading, updated_at')
      .eq('role', 'responder')
      .gte('updated_at', thirtyMinutesAgo.toISOString())
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('Error fetching responder live locations:', error);
      return { data: [], error };
    }

    return {
      data: (data || []).map((loc) => ({
        user_id: loc.user_id,
        lat: loc.lat,
        lng: loc.lng,
        updated_at: loc.updated_at,
        accuracy: loc.accuracy,
        speed: loc.speed,
        heading: loc.heading,
      })),
      error: null,
    };
  } catch (error) {
    console.error('Error in getResponderLiveLocations:', error);
    return { data: [], error };
  }
}

/**
 * Get responder profiles from responders table
 * Joins with users table to get user data (name, phone, email, etc.)
 * Filters by verified status and availability
 */
export async function getResponderProfiles(filters?: {
  is_available?: boolean;
  is_on_duty?: boolean;
  verification_status?: 'pending' | 'verified' | 'rejected';
  vehicle_type?: string;
}): Promise<{
  data: ResponderProfile[];
  error: any;
}> {
  try {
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
          avatar_url,
          is_verified,
          is_active
        )
      `)
      .order('created_at', { ascending: false });

    if (filters?.verification_status) {
      query = query.eq('verification_status', filters.verification_status);
    } else {
      // Default: only verified responders
      query = query.eq('verification_status', 'verified');
    }

    if (filters?.is_available !== undefined) {
      query = query.eq('is_available', filters.is_available);
    }

    if (filters?.is_on_duty !== undefined) {
      query = query.eq('is_on_duty', filters.is_on_duty);
    }

    if (filters?.vehicle_type) {
      query = query.eq('vehicle_type', filters.vehicle_type);
    }

    const { data, error } = await query;

    if (error) {
      console.error('Error fetching responder profiles:', error);
      return { data: [], error };
    }

    return {
      data: (data || []).map((r) => {
        const user = Array.isArray(r.users) ? r.users[0] : r.users;
        
        // Create a composite name with multiple fallbacks
        const compositeName = user?.name || 
                              user?.full_name || 
                              (user?.first_name && user?.last_name ? `${user.first_name} ${user.last_name}` : '') ||
                              r.organization_name || 
                              r.badge_number ||
                              `Responder ${r.user_id?.substring(0, 8)}` ||
                              'Unknown Responder';
        
        return {
          id: r.id,
          user_id: r.user_id,
          organization_name: r.organization_name || null,
          badge_number: r.badge_number || null,
          vehicle_type: r.vehicle_type || null,
          is_available: r.is_available ?? false,
          is_on_duty: r.is_on_duty ?? false,
          verification_status: r.verification_status || 'pending',
          rating: r.rating || null,
          total_responses: r.total_responses || 0,
          created_at: r.created_at,
          updated_at: r.updated_at,
          // User data from users table with improved fallbacks
          name: compositeName,
          phone: user?.phone || user?.phone_number || null,
          phone_number: user?.phone_number || user?.phone || null,
          email: user?.email || null,
          full_name: compositeName,
          first_name: user?.first_name || null,
          last_name: user?.last_name || null,
          avatar_url: user?.avatar_url || null,
          is_verified: user?.is_verified ?? null,
          is_active: user?.is_active ?? null,
        };
      }),
      error: null,
    };
  } catch (error) {
    console.error('Error in getResponderProfiles:', error);
    return { data: [], error };
  }
}

/**
 * Get responders with live locations (combined query)
 * Joins responders table with live_locations table
 * Returns verified, available, on-duty responders with recent location data
 */
export async function getRespondersWithLocations(filters?: {
  is_available?: boolean;
  is_on_duty?: boolean;
  vehicle_type?: string;
  minLocationAge?: number; // minutes, default 30
}): Promise<{
  data: ResponderWithLocation[];
  error: any;
}> {
  try {
    const minAge = filters?.minLocationAge || 30;
    const cutoffTime = new Date();
    cutoffTime.setMinutes(cutoffTime.getMinutes() - minAge);

    // First, get all verified responders with user data
    const { data: responders, error: respondersError } = await supabase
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
          avatar_url,
          is_verified,
          is_active
        )
      `)
      .eq('verification_status', 'verified');

    if (respondersError) {
      // If RLS recursion or users join fails, try fallback without users join
      if (respondersError.code === '42P17' || respondersError.message?.includes('infinite recursion') || respondersError.message?.includes('does not exist')) {
        console.warn('⚠️ Responder query failed (RLS or column issue) - trying fallback without users join...');
        const { data: fallbackResponders, error: fallbackError } = await supabase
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
            updated_at
          `)
          .eq('verification_status', 'verified');
        
        if (fallbackError) {
          console.error('Error fetching responders (fallback also failed):', fallbackError);
          return { data: [], error: fallbackError };
        }
        
        // Return responders without user data - use responder table fields as fallback
        return { 
          data: (fallbackResponders || []).map((r: any) => ({
            ...r,
            name: r.organization_name || r.badge_number || `Responder ${r.user_id?.substring(0, 8)}` || 'Unknown',
            full_name: r.organization_name || r.badge_number || `Responder ${r.user_id?.substring(0, 8)}` || 'Unknown',
            phone: null,
            phone_number: null,
            email: null,
            avatar_url: null,
            is_verified: null,
            is_active: null
          })),
          error: null 
        };
      }
      console.error('Error fetching responders:', respondersError);
      return { data: [], error: respondersError };
    }

    if (!responders || responders.length === 0) {
      return { data: [], error: null };
    }

    // Apply filters
    let filteredResponders = responders;
    if (filters?.is_available !== undefined) {
      filteredResponders = filteredResponders.filter((r) => r.is_available === filters.is_available);
    }
    if (filters?.is_on_duty !== undefined) {
      filteredResponders = filteredResponders.filter((r) => r.is_on_duty === filters.is_on_duty);
    }
    if (filters?.vehicle_type) {
      filteredResponders = filteredResponders.filter((r) => r.vehicle_type === filters.vehicle_type);
    }

    // Get user IDs
    const userIds = filteredResponders.map((r) => r.user_id);

    if (userIds.length === 0) {
      return { data: [], error: null };
    }

    // Get live locations for these responders
    const { data: locations, error: locationsError } = await supabase
      .from('live_locations')
      .select('user_id, lat, lng, accuracy, speed, heading, updated_at')
      .eq('role', 'responder')
      .in('user_id', userIds)
      .gte('updated_at', cutoffTime.toISOString());

    if (locationsError) {
      console.error('Error fetching live locations:', locationsError);
      // Still return responders without locations
      return {
        data: filteredResponders.map((r) => ({
          ...r,
          latitude: 0,
          longitude: 0,
          location_updated_at: '',
        })),
        error: locationsError,
      };
    }

    // Create location map
    const locationMap = new Map<string, ResponderLiveLocation>();
    (locations || []).forEach((loc) => {
      locationMap.set(loc.user_id, {
        user_id: loc.user_id,
        lat: loc.lat,
        lng: loc.lng,
        updated_at: loc.updated_at,
        accuracy: loc.accuracy,
        speed: loc.speed,
        heading: loc.heading,
      });
    });

    // Combine responders with locations and user data
    const respondersWithLocations: ResponderWithLocation[] = filteredResponders
      .map((responder): ResponderWithLocation | null => {
        const location = locationMap.get(responder.user_id);
        if (!location) {
          return null; // Skip responders without recent location
        }

        // Extract user data (handle both array and object formats)
        const user = Array.isArray(responder.users) ? responder.users[0] : responder.users;

        // Create a composite name with multiple fallbacks
        const compositeName = user?.name || 
                              user?.full_name || 
                              (user?.first_name && user?.last_name ? `${user.first_name} ${user.last_name}` : '') ||
                              responder.organization_name || 
                              responder.badge_number ||
                              `Responder ${responder.user_id?.substring(0, 8)}`;

        const result: ResponderWithLocation = {
          id: responder.id,
          user_id: responder.user_id,
          organization_name: responder.organization_name || undefined,
          badge_number: responder.badge_number || undefined,
          vehicle_type: responder.vehicle_type || undefined,
          is_available: responder.is_available ?? false,
          is_on_duty: responder.is_on_duty ?? false,
          verification_status: responder.verification_status || 'verified',
          rating: responder.rating || undefined,
          total_responses: responder.total_responses || 0,
          created_at: responder.created_at,
          updated_at: responder.updated_at,
          latitude: location.lat,
          longitude: location.lng,
          location_updated_at: location.updated_at,
          accuracy: location.accuracy,
          speed: location.speed,
          heading: location.heading,
          // User data from users table with improved fallbacks
          name: compositeName,
          phone: user?.phone || user?.phone_number || undefined,
          phone_number: user?.phone_number || user?.phone || undefined,
          email: user?.email || undefined,
          full_name: compositeName,
          first_name: user?.first_name || undefined,
          last_name: user?.last_name || undefined,
          avatar_url: user?.avatar_url || undefined,
          is_verified: user?.is_verified ?? undefined,
          is_active: user?.is_active ?? undefined,
        };
        
        return result;
      })
      .filter((r): r is ResponderWithLocation => r !== null);

    return { data: respondersWithLocations, error: null };
  } catch (error) {
    console.error('Error in getRespondersWithLocations:', error);
    return { data: [], error };
  }
}

/**
 * Subscribe to responder location updates in realtime
 */
export function subscribeToResponderLocations(
  callback: (payload: {
    eventType: 'INSERT' | 'UPDATE' | 'DELETE';
    new?: ResponderLiveLocation;
    old?: ResponderLiveLocation;
  }) => void
) {
  const channel = supabase
    .channel('responder-locations')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_locations',
        filter: "role=eq.responder",
      },
      (payload) => {
        if (payload.eventType === 'DELETE' && payload.old) {
          callback({
            eventType: 'DELETE',
            old: payload.old as ResponderLiveLocation,
          });
        } else if (payload.eventType === 'INSERT' && payload.new) {
          callback({
            eventType: 'INSERT',
            new: payload.new as ResponderLiveLocation,
          });
        } else if (payload.eventType === 'UPDATE' && payload.new) {
          callback({
            eventType: 'UPDATE',
            new: payload.new as ResponderLiveLocation,
            old: payload.old as ResponderLiveLocation,
          });
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Subscribe to responder profile updates in realtime
 */
export function subscribeToResponderProfiles(
  callback: (payload: {
    eventType: 'INSERT' | 'UPDATE' | 'DELETE';
    new?: ResponderProfile;
    old?: ResponderProfile;
  }) => void
) {
  const channel = supabase
    .channel('responder-profiles')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'responders',
      },
      (payload) => {
        if (payload.eventType === 'DELETE' && payload.old) {
          callback({
            eventType: 'DELETE',
            old: payload.old as ResponderProfile,
          });
        } else if (payload.eventType === 'INSERT' && payload.new) {
          callback({
            eventType: 'INSERT',
            new: payload.new as ResponderProfile,
          });
        } else if (payload.eventType === 'UPDATE' && payload.new) {
          callback({
            eventType: 'UPDATE',
            new: payload.new as ResponderProfile,
            old: payload.old as ResponderProfile,
          });
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Get a single responder by user_id with location
 */
export async function getResponderById(userId: string): Promise<{
  data: ResponderWithLocation | null;
  error: any;
}> {
  try {
    // Get responder profile with user data
    const { data: responder, error: responderError } = await supabase
      .from('responders')
      .select(`
        *,
        users:user_id (
          id,
          name,
          phone,
          phone_number,
          email,
          full_name,
          avatar_url,
          is_verified,
          is_active
        )
      `)
      .eq('user_id', userId)
      .single();

    if (responderError || !responder) {
      return { data: null, error: responderError };
    }

    // Get latest location
    const { data: location, error: locationError } = await supabase
      .from('live_locations')
      .select('lat, lng, accuracy, speed, heading, updated_at')
      .eq('user_id', userId)
      .eq('role', 'responder')
      .order('updated_at', { ascending: false })
      .limit(1)
      .single();

    // Extract user data (handle both array and object formats)
    const user = Array.isArray(responder.users) ? responder.users[0] : responder.users;

    // Create a composite name with multiple fallbacks
    const compositeName = user?.name || 
                          user?.full_name || 
                          (user?.first_name && user?.last_name ? `${user.first_name} ${user.last_name}` : '') ||
                          responder.organization_name || 
                          responder.badge_number ||
                          `Responder ${responder.user_id?.substring(0, 8)}` ||
                          'Unknown Responder';

    const result: ResponderWithLocation = {
      id: responder.id,
      user_id: responder.user_id,
      organization_name: responder.organization_name || null,
      badge_number: responder.badge_number || null,
      vehicle_type: responder.vehicle_type || null,
      is_available: responder.is_available ?? false,
      is_on_duty: responder.is_on_duty ?? false,
      verification_status: responder.verification_status || 'pending',
      rating: responder.rating || null,
      total_responses: responder.total_responses || 0,
      created_at: responder.created_at,
      updated_at: responder.updated_at,
      latitude: location?.lat || 0,
      longitude: location?.lng || 0,
      location_updated_at: location?.updated_at || '',
      accuracy: location?.accuracy,
      speed: location?.speed,
      heading: location?.heading,
      // User data from users table with improved fallbacks
      name: compositeName,
      phone: user?.phone || user?.phone_number || null,
      phone_number: user?.phone_number || user?.phone || null,
      email: user?.email || null,
      full_name: compositeName,
      first_name: user?.first_name || null,
      last_name: user?.last_name || null,
      avatar_url: user?.avatar_url || null,
      is_verified: user?.is_verified ?? null,
      is_active: user?.is_active ?? null,
    };

    return { data: result, error: locationError };
  } catch (error) {
    console.error('Error in getResponderById:', error);
    return { data: null, error };
  }
}
