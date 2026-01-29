import { supabase } from '../supabase';

/**
 * Comprehensive Admin Data Service
 * Provides access to all database tables for the A-SOS application
 * Based on database schema documentation
 */
export class AdminDataService {
  
  // ==================== USERS & PROFILES ====================
  
  /**
   * Get all users with optional filters
   */
  static async getAllUsers(filters?: {
    role?: string;
    is_verified?: boolean;
    is_active?: boolean;
    search?: string;
  }) {
    try {
      let query = supabase
        .from('users')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.role) {
        query = query.eq('role', filters.role);
      }
      if (filters?.is_verified !== undefined) {
        query = query.eq('is_verified', filters.is_verified);
      }
      if (filters?.is_active !== undefined) {
        query = query.eq('is_active', filters.is_active);
      }
      if (filters?.search) {
        query = query.or(`email.ilike.%${filters.search}%,first_name.ilike.%${filters.search}%,last_name.ilike.%${filters.search}%`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching users:', error);
      return { data: [], error };
    }
  }

  /**
   * Get user profiles
   */
  static async getUserProfiles(filters?: { user_id?: string; is_profile_complete?: boolean }) {
    try {
      let query = supabase
        .from('user_profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.is_profile_complete !== undefined) {
        query = query.eq('is_profile_complete', filters.is_profile_complete);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching user profiles:', error);
      return { data: [], error };
    }
  }

  /**
   * Get onboarding status
   */
  static async getOnboardingStatus(filters?: { email?: string; completed?: boolean }) {
    try {
      let query = supabase
        .from('onboarding_status')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.email) {
        query = query.eq('email', filters.email);
      }
      if (filters?.completed !== undefined) {
        query = query.eq('completed', filters.completed);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching onboarding status:', error);
      return { data: [], error };
    }
  }

  // ==================== SOS ALERTS & LOCATIONS ====================

  /**
   * Get SOS locations (real-time location updates during active SOS)
   */
  static async getSOSLocations(filters?: { sos_id?: string }) {
    try {
      let query = supabase
        .from('sos_locations')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching SOS locations:', error);
      return { data: [], error };
    }
  }

  /**
   * Get location history
   */
  static async getLocationHistory(filters?: { user_id?: string; date_from?: string; date_to?: string }) {
    try {
      let query = supabase
        .from('location_history')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.date_from) {
        query = query.gte('timestamp', filters.date_from);
      }
      if (filters?.date_to) {
        query = query.lte('timestamp', filters.date_to);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching location history:', error);
      return { data: [], error };
    }
  }

  // ==================== SOS ASSIGNMENTS & RESPONDERS ====================

  /**
   * Get SOS assignments (helper assignments to SOS alerts)
   */
  static async getSOSAssignments(filters?: { sos_id?: string; helper_id?: string; status?: string }) {
    try {
      let query = supabase
        .from('sos_assignments')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }
      if (filters?.helper_id) {
        query = query.eq('helper_id', filters.helper_id);
      }
      if (filters?.status) {
        query = query.eq('status', filters.status);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching SOS assignments:', error);
      return { data: [], error };
    }
  }

  /**
   * Get responders (emergency responders available for SOS)
   * ✅ FIXED: Uses 'responders' table joined with 'users' table (consistent with schema)
   */
  static async getResponders(filters?: { is_available?: boolean; user_id?: string }) {
    try {
      // ✅ FIXED: Use responders table joined with users table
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
            is_active
          )
        `)
        .order('created_at', { ascending: false });

      if (filters?.is_available !== undefined) {
        query = query.eq('is_available', filters.is_available);
      }
      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }

      const { data, error } = await query;
      if (error) {
        // Suppress 404 errors for missing tables (table doesn't exist)
        if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('404')) {
          return { data: [], error: null };
        }
        throw error;
      }

      // Map to include user data
      const mappedData = (data || []).map((r: any) => {
        const user = Array.isArray(r.users) ? r.users[0] : r.users;
        return {
          ...r,
          // Add user fields to top level for easier access
          name: user?.name || user?.full_name || r.organization_name,
          phone: user?.phone || user?.phone_number,
          email: user?.email,
          avatar_url: user?.avatar_url,
          is_verified: r.verification_status === 'verified',
        };
      });

      return { data: mappedData, error: null };
    } catch (error) {
      console.error('Error fetching responders:', error);
      return { data: [], error };
    }
  }

  /**
   * Get helper locations (real-time location of helpers responding to SOS)
   */
  static async getHelperLocations(filters?: { helper_id?: string; sos_id?: string }) {
    try {
      let query = supabase
        .from('helper_locations')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.helper_id) {
        query = query.eq('helper_id', filters.helper_id);
      }
      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching helper locations:', error);
      return { data: [], error };
    }
  }

  /**
   * Get helper ETA updates
   */
  static async getHelperETAUpdates(filters?: { helper_id?: string; sos_id?: string }) {
    try {
      let query = supabase
        .from('helper_eta_updates')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.helper_id) {
        query = query.eq('helper_id', filters.helper_id);
      }
      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching helper ETA updates:', error);
      return { data: [], error };
    }
  }

  /**
   * Get emergency responses
   */
  static async getEmergencyResponses(filters?: { helper_id?: string; sos_id?: string; response_status?: string }) {
    try {
      let query = supabase
        .from('emergency_responses')
        .select('*')
        .order('response_time', { ascending: false });

      if (filters?.helper_id) {
        query = query.eq('helper_id', filters.helper_id);
      }
      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }
      if (filters?.response_status) {
        query = query.eq('response_status', filters.response_status);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching emergency responses:', error);
      return { data: [], error };
    }
  }

  // ==================== MESSAGES & COMMUNICATIONS ====================

  /**
   * Get user messages (messages during emergency chat)
   */
  static async getUserMessages(filters?: { 
    user_id?: string; 
    emergency_id?: string; 
    is_emergency_active?: boolean;
    is_helper_message?: boolean;
  }) {
    try {
      let query = supabase
        .from('user_messages')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.emergency_id) {
        query = query.eq('emergency_id', filters.emergency_id);
      }
      if (filters?.is_emergency_active !== undefined) {
        query = query.eq('is_emergency_active', filters.is_emergency_active);
      }
      if (filters?.is_helper_message !== undefined) {
        query = query.eq('is_helper_message', filters.is_helper_message);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching user messages:', error);
      return { data: [], error };
    }
  }

  /**
   * Get admin messages (admin/operator messages in emergency chat)
   */
  static async getAdminMessages(filters?: { 
    user_id?: string; 
    emergency_id?: string; 
    admin_name?: string;
  }) {
    try {
      let query = supabase
        .from('admin_messages')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.emergency_id) {
        query = query.eq('emergency_id', filters.emergency_id);
      }
      if (filters?.admin_name) {
        query = query.eq('admin_name', filters.admin_name);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching admin messages:', error);
      return { data: [], error };
    }
  }

  /**
   * Get chat messages (community chat messages)
   */
  static async getChatMessages(filters?: { 
    community_id?: string; 
    user_id?: string;
    message_type?: string;
  }) {
    try {
      let query = supabase
        .from('chat_messages')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.community_id) {
        query = query.eq('community_id', filters.community_id);
      }
      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.message_type) {
        query = query.eq('message_type', filters.message_type);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching chat messages:', error);
      return { data: [], error };
    }
  }

  /**
   * Get encrypted messages
   */
  static async getEncryptedMessages(filters?: { sender_id?: string; receiver_id?: string }) {
    try {
      let query = supabase
        .from('encrypted_messages')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.sender_id) {
        query = query.eq('sender_id', filters.sender_id);
      }
      if (filters?.receiver_id) {
        query = query.eq('receiver_id', filters.receiver_id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching encrypted messages:', error);
      return { data: [], error };
    }
  }

  /**
   * Get secure channels
   */
  static async getSecureChannels(filters?: { channel_name?: string }) {
    try {
      let query = supabase
        .from('secure_channels')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.channel_name) {
        query = query.ilike('channel_name', `%${filters.channel_name}%`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching secure channels:', error);
      return { data: [], error };
    }
  }

  /**
   * Get communities
   */
  static async getCommunities(filters?: { 
    creator_id?: string; 
    is_public?: boolean;
    search?: string;
  }) {
    try {
      let query = supabase
        .from('communities')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.creator_id) {
        query = query.eq('creator_id', filters.creator_id);
      }
      if (filters?.is_public !== undefined) {
        query = query.eq('is_public', filters.is_public);
      }
      if (filters?.search) {
        query = query.or(`name.ilike.%${filters.search}%,description.ilike.%${filters.search}%`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching communities:', error);
      return { data: [], error };
    }
  }

  // ==================== NOTIFICATIONS ====================

  /**
   * Get emergency notifications
   */
  static async getEmergencyNotifications(filters?: { 
    user_id?: string; 
    emergency_id?: string;
    type?: string;
  }) {
    try {
      let query = supabase
        .from('emergency_notifications')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.emergency_id) {
        query = query.eq('emergency_id', filters.emergency_id);
      }
      if (filters?.type) {
        query = query.eq('type', filters.type);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching emergency notifications:', error);
      return { data: [], error };
    }
  }

  /**
   * Get helper notifications
   */
  static async getHelperNotifications(filters?: { 
    helper_id?: string; 
    sos_id?: string;
    is_read?: boolean;
    notification_type?: string;
  }) {
    try {
      let query = supabase
        .from('helper_notifications')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.helper_id) {
        query = query.eq('helper_id', filters.helper_id);
      }
      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }
      if (filters?.is_read !== undefined) {
        query = query.eq('is_read', filters.is_read);
      }
      if (filters?.notification_type) {
        query = query.eq('notification_type', filters.notification_type);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching helper notifications:', error);
      return { data: [], error };
    }
  }

  /**
   * Get general notifications
   */
  static async getNotifications(filters?: { 
    user_id?: string;
    type?: string;
    is_read?: boolean;
  }) {
    try {
      let query = supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.type) {
        query = query.eq('type', filters.type);
      }
      if (filters?.is_read !== undefined) {
        query = query.eq('is_read', filters.is_read);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching notifications:', error);
      return { data: [], error };
    }
  }

  // ==================== MEDIA & ATTACHMENTS ====================

  /**
   * Get media attachments
   */
  static async getMediaAttachments(filters?: { 
    sos_id?: string; 
    user_id?: string;
    file_type?: string;
  }) {
    try {
      let query = supabase
        .from('media_attachments')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }
      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.file_type) {
        query = query.eq('file_type', filters.file_type);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching media attachments:', error);
      return { data: [], error };
    }
  }

  // ==================== LOCATION SHARING ====================

  /**
   * Get location shares
   */
  static async getLocationShares(filters?: { 
    user_id?: string; 
    contact_id?: string;
  }) {
    try {
      let query = supabase
        .from('location_shares')
        .select('*')
        .order('shared_at', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.contact_id) {
        query = query.eq('contact_id', filters.contact_id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching location shares:', error);
      return { data: [], error };
    }
  }

  // ==================== SETTINGS ====================

  /**
   * Get user settings
   */
  static async getUserSettings(filters?: { user_id?: string }) {
    try {
      let query = supabase
        .from('user_settings')
        .select('*')
        .order('updated_at', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching user settings:', error);
      return { data: [], error };
    }
  }

  // ==================== EMAIL VERIFICATIONS ====================

  /**
   * Get email verifications
   */
  static async getEmailVerifications(filters?: { 
    email?: string;
    status?: string;
    delivery_method?: string;
  }) {
    try {
      let query = supabase
        .from('email_verifications')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.email) {
        query = query.eq('email', filters.email);
      }
      if (filters?.status) {
        query = query.eq('status', filters.status);
      }
      if (filters?.delivery_method) {
        query = query.eq('delivery_method', filters.delivery_method);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching email verifications:', error);
      return { data: [], error };
    }
  }

  // ==================== ANALYTICS ====================

  /**
   * Get analytics events
   */
  static async getAnalyticsEvents(filters?: { 
    user_id?: string;
    event_name?: string;
    event_type?: string;
    date_from?: string;
    date_to?: string;
  }) {
    try {
      let query = supabase
        .from('analytics_events')
        .select('*')
        .order('timestamp', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.event_name) {
        query = query.eq('event_name', filters.event_name);
      }
      if (filters?.event_type) {
        query = query.eq('event_type', filters.event_type);
      }
      if (filters?.date_from) {
        query = query.gte('timestamp', filters.date_from);
      }
      if (filters?.date_to) {
        query = query.lte('timestamp', filters.date_to);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching analytics events:', error);
      return { data: [], error };
    }
  }

  /**
   * Get SOS analytics
   */
  static async getSOSAnalytics(filters?: { sos_id?: string }) {
    try {
      let query = supabase
        .from('sos_analytics')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.sos_id) {
        query = query.eq('sos_id', filters.sos_id);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching SOS analytics:', error);
      return { data: [], error };
    }
  }

  // ==================== EMERGENCY CONTACTS ====================

  /**
   * Get all emergency contacts (admin view - can see all)
   */
  static async getAllEmergencyContacts(filters?: { 
    user_id?: string;
    is_primary?: boolean;
    is_active?: boolean;
  }) {
    try {
      let query = supabase
        .from('emergency_contacts')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.user_id) {
        query = query.eq('user_id', filters.user_id);
      }
      if (filters?.is_primary !== undefined) {
        query = query.eq('is_primary', filters.is_primary);
      }
      if (filters?.is_active !== undefined) {
        query = query.eq('is_active', filters.is_active);
      }

      const { data, error } = await query;
      if (error) throw error;
      return { data: data || [], error: null };
    } catch (error) {
      console.error('Error fetching emergency contacts:', error);
      return { data: [], error };
    }
  }

  // ==================== UTILITY METHODS ====================

  /**
   * Test database connection and table access
   */
  static async testTableAccess(tableName: string) {
    try {
      const { data, error } = await supabase
        .from(tableName)
        .select('id')
        .limit(1);

      if (error) {
        return { 
          accessible: false, 
          error: error.message,
          code: error.code 
        };
      }

      return { 
        accessible: true, 
        error: null,
        rowCount: data?.length || 0
      };
    } catch (error: any) {
      return { 
        accessible: false, 
        error: error.message || 'Unknown error',
        code: null
      };
    }
  }

  /**
   * Get table statistics
   */
  static async getTableStats(tableName: string) {
    try {
      const { count, error } = await supabase
        .from(tableName)
        .select('*', { count: 'exact', head: true });

      if (error) throw error;

      return { 
        count: count || 0, 
        error: null 
      };
    } catch (error: any) {
      return { 
        count: 0, 
        error: error.message 
      };
    }
  }

  /**
   * Get all tables status (which tables are accessible)
   */
  static async getAllTablesStatus() {
    const tables = [
      'users',
      'sos_alerts',
      'sos_media',
      'sos_locations',
      'emergency_contacts',
      'user_profiles',
      'email_verifications',
      'location_history',
      'sos_assignments',
      'responders',
      'helper_locations',
      'helper_eta_updates',
      'user_messages',
      'admin_messages',
      'emergency_notifications',
      'helper_notifications',
      'emergency_responses',
      'media_attachments',
      'location_shares',
      'user_settings',
      'onboarding_status',
      'analytics_events',
      'sos_analytics',
      'encrypted_messages',
      'secure_channels',
      'communities',
      'chat_messages',
      'notifications',
      'emergency_services'
    ];

    const results: Record<string, { accessible: boolean; count?: number; error?: string }> = {};

    for (const table of tables) {
      const accessTest = await this.testTableAccess(table);
      if (accessTest.accessible) {
        const stats = await this.getTableStats(table);
        results[table] = {
          accessible: true,
          count: stats.count,
          error: stats.error || undefined
        };
      } else {
        results[table] = {
          accessible: false,
          error: accessTest.error
        };
      }
    }

    return results;
  }
}
