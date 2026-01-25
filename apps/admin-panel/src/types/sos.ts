export type EmergencyType = 'medical' | 'fire' | 'police' | 'accident' | 'other';
export type SOSStatus = 'active' | 'assigned' | 'resolved' | 'cancelled';
export type HelperStatus = 'available' | 'busy' | 'offline';

export interface SOSEvent {
  id: string;
  user_id: string;
  emergency_type: EmergencyType;
  status: SOSStatus;
  priority: string;
  latitude: number;
  longitude: number;
  address: string | null;
  city: string | null;
  country: string | null;
  description: string | null;
  severity: string | null;
  is_test: boolean;
  last_status_message: string | null;
  triggered_at: string;
  last_media_update: string | null;
  last_status_update: string | null;
  resolved_at: string | null;
  updated_at: string;
  resolution_notes: string | null;
  resolved_by: string | null;
  device_info: any | null;
  app_version: string | null;
  created_at: string;
  user?: {
    // Core identity fields
    id?: string;
    email?: string | null;
    full_name?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    name?: string | null;
    // Phone fields
    phone?: string | null;
    phone_number?: string | null;
    // Emergency contact information
    emergency_contact_name?: string | null;
    emergency_contact_phone?: string | null;
    emergency_contact_relationship?: string | null;
    // Role and type
    role?: string | null;
    user_type?: string | null;
    // Personal information
    blood_group?: string | null;
    date_of_birth?: string | null;
    address?: string | null;
    emergency_notes?: string | null;
    // Location
    latitude?: number | null;
    longitude?: number | null;
    // Status flags
    is_active?: boolean | null;
    is_available?: boolean | null;
    is_verified?: boolean | null;
    // Onboarding status
    onboarding_completed?: boolean | null;
    personal_info_completed?: boolean | null;
    pin_created?: boolean | null;
    permissions_granted?: boolean | null;
    // Preferences and device info
    emergency_preferences?: any;
    device_info?: any;
    fcm_token?: string | null;
    // Activity tracking
    last_activity?: string | null;
    last_active_at?: string | null;
    // Timestamps
    created_at?: string | null;
    updated_at?: string | null;
    // Display-friendly computed fields
    displayName?: string;
    displayPhone?: string;
  };
  assigned_helper?: {
    id: string;
    name: string;
    phone: string;
  };
  assigned_responder?: {
    id: string;
    name: string;
    phone: string;
    organization: string;
  };
  media?: Media[];
  // Legacy fields for backward compatibility
  assigned_helper_id?: string | null;
  assigned_responder_id?: string | null;
}

export interface Helper {
  id: string;
  user_id: string;
  name: string;
  phone: string;
  latitude: number;
  longitude: number;
  status: HelperStatus;
  emergency_types: EmergencyType[];
  max_distance: number;
  rating: number;
  total_helps: number;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
  user?: {
    email: string;
    avatar_url: string | null;
  };
}

export interface Responder {
  id: string;
  user_id: string;
  name?: string;
  phone?: string;
  organization?: string;
  organization_name?: string;
  badge_number?: string;
  vehicle_type?: 'ambulance' | 'police' | 'fire' | 'other';
  department?: string;
  latitude: number;
  longitude: number;
  status?: HelperStatus;
  emergency_types?: EmergencyType[];
  is_verified?: boolean;
  is_available?: boolean;
  is_on_duty?: boolean;
  verification_status?: 'pending' | 'verified' | 'rejected';
  rating?: number;
  total_responses?: number;
  accuracy?: number;
  speed?: number;
  heading?: number;
  location_updated_at?: string;
  created_at?: string;
  updated_at?: string;
  user?: {
    email: string;
    avatar_url: string | null;
  };
}

export interface Hospital {
  id: string;
  name: string;
  phone: string;
  address: string;
  latitude: number;
  longitude: number;
  emergency_services: string[];
  is_24_hours: boolean;
  created_at: string;
  updated_at: string;
}

export interface Location {
  id: string;
  user_id: string | null;
  name: string;
  latitude: number;
  longitude: number;
  address: string | null;
  is_favorite: boolean;
  created_at: string;
}

export interface SOSEventFilters {
  status?: SOSStatus[];
  emergency_type?: EmergencyType[];
  priority?: number[];
  date_from?: string;
  date_to?: string;
  assigned?: boolean;
  search?: string;
}

export interface HelperFilters {
  status?: HelperStatus[];
  emergency_types?: EmergencyType[];
  verified?: boolean;
  search?: string;
}

export interface ResponderFilters {
  status?: HelperStatus[];
  emergency_types?: EmergencyType[];
  organization?: string;
  verified?: boolean;
  search?: string;
}

export interface SOSEventStats {
  total: number;
  active: number;
  assigned: number;
  resolved: number;
  cancelled: number;
  byType: Record<EmergencyType, number>;
  byPriority: Record<number, number>;
  avgResponseTime: number;
  avgResolutionTime: number;
}

export interface HelperStats {
  total: number;
  available: number;
  busy: number;
  offline: number;
  verified: number;
  avgRating: number;
  totalHelps: number;
}

export interface ResponderStats {
  total: number;
  available: number;
  busy: number;
  offline: number;
  verified: number;
  byOrganization: Record<string, number>;
}

export interface MapMarker {
  id: string;
  type: 'sos' | 'helper' | 'responder' | 'hospital' | 'user';
  latitude: number;
  longitude: number;
  data: SOSEvent | Helper | Responder | Hospital | Location;
  popup?: {
    title: string;
    content: string;
    actions?: Array<{
      label: string;
      action: () => void;
      variant?: 'primary' | 'secondary' | 'danger';
    }>;
  };
}

export interface RouteInfo {
  distance: number; // in kilometers
  duration: number; // in seconds
  polyline: [number, number][]; // coordinates for route display
}

export interface EmergencyContact {
  id: string;
  user_id: string;
  name: string;
  phone_number: string;
  email: string | null;
  relationship: string;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
  // Legacy field for backward compatibility
  phone?: string;
} 