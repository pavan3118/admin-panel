/**
 * Marker Color Utilities
 * Provides color coding based on severity, status, and type
 */

export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type SOSStatus = 'active' | 'assigned' | 'resolved' | 'cancelled';

/**
 * Get marker color based on severity and status
 */
export function getMarkerColor(
  severity: Severity | string | null | undefined,
  status: SOSStatus | string | null | undefined
): string {
  // Resolved/cancelled = green
  if (status === 'resolved' || status === 'cancelled') {
    return '#10b981'; // green
  }

  // Assigned = blue
  if (status === 'assigned') {
    return '#3b82f6'; // blue
  }

  // Active status - color by severity
  const severityColors: Record<string, string> = {
    critical: '#ef4444', // red - blinking
    high: '#f97316', // orange
    medium: '#eab308', // yellow
    low: '#3b82f6', // blue
  };

  const normalizedSeverity = (severity || 'medium').toLowerCase();
  return severityColors[normalizedSeverity] || severityColors.medium;
}

/**
 * Get marker color for responder based on availability
 */
export function getResponderMarkerColor(
  isAvailable: boolean,
  isOnDuty: boolean
): string {
  if (!isOnDuty) return '#6b7280'; // gray - off duty
  if (!isAvailable) return '#f59e0b'; // amber - busy
  return '#22c55e'; // green - available
}

/**
 * Get vehicle icon emoji
 */
export function getVehicleIcon(vehicleType: string | null | undefined): string {
  const type = (vehicleType || '').toLowerCase();
  
  if (type.includes('ambulance')) return '🚑';
  if (type.includes('police')) return '🚓';
  if (type.includes('fire')) return '🚒';
  
  return '🚗'; // default car
}

/**
 * Check if marker should blink (critical severity)
 */
export function shouldBlink(severity: Severity | string | null | undefined): boolean {
  return (severity || '').toLowerCase() === 'critical';
}

/**
 * Get status badge color
 */
export function getStatusBadgeColor(status: SOSStatus | string | null | undefined): string {
  const statusColors: Record<string, string> = {
    active: '#ef4444', // red
    assigned: '#3b82f6', // blue
    resolved: '#10b981', // green
    cancelled: '#6b7280', // gray
  };

  const normalizedStatus = (status || 'active').toLowerCase();
  return statusColors[normalizedStatus] || statusColors.active;
}
