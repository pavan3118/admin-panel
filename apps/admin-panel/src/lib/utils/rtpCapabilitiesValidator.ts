/**
 * RTP Capabilities Validator
 * 
 * Validates and sanitizes RTP capabilities received from mediasoup server
 * to ensure compatibility with mediasoup-client library.
 * 
 * Fixes common issues:
 * - Header extensions with invalid or missing 'kind' property
 * - Missing required fields in codecs
 * - Invalid data structures
 */

import type { RtpCapabilities } from 'mediasoup-client/lib/types';

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  sanitized: RtpCapabilities;
}

/**
 * Validate and sanitize RTP capabilities
 * 
 * @param rtpCapabilities Raw RTP capabilities from server
 * @returns Sanitized RTP capabilities with valid structure
 */
export function validateAndSanitizeRtpCapabilities(
  rtpCapabilities: any
): RtpCapabilities {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!rtpCapabilities) {
    throw new Error('RTP capabilities are required');
  }

  // Ensure codecs array exists
  if (!rtpCapabilities.codecs) {
    rtpCapabilities.codecs = [];
    warnings.push('No codecs found in RTP capabilities');
  } else if (!Array.isArray(rtpCapabilities.codecs)) {
    // Convert object to array if needed
    if (typeof rtpCapabilities.codecs === 'object') {
      rtpCapabilities.codecs = Object.values(rtpCapabilities.codecs);
      warnings.push('Converted codecs from object to array');
    } else {
      throw new Error('Invalid RTP capabilities: codecs must be an array');
    }
  }

  // Validate and filter codecs
  const originalCodecsCount = rtpCapabilities.codecs.length;
  rtpCapabilities.codecs = rtpCapabilities.codecs.filter((codec: any, index: number) => {
    // Required fields for all codecs
    if (!codec.mimeType) {
      warnings.push(`Codec ${index} missing mimeType, filtering out`);
      return false;
    }
    // Filter out RTX (retransmission) codecs — they cause "media codec not supported [mimeType:video/rtx]"
    // RTX is not a media codec; device.load() / server validation can reject it. Keep only real media codecs.
    if (codec.mimeType.toLowerCase() === 'video/rtx' || codec.mimeType.toLowerCase() === 'audio/rtx') {
      warnings.push(`Codec ${index} RTX (${codec.mimeType}) filtered out — not a media codec`);
      return false;
    }
    if (!codec.clockRate) {
      warnings.push(`Codec ${index} missing clockRate, filtering out`);
      return false;
    }
    // Channels is only required for audio codecs
    if (codec.mimeType.startsWith('audio/') && codec.channels === undefined) {
      warnings.push(`Audio codec ${index} missing channels, filtering out`);
      return false;
    }
    return true;
  });

  if (rtpCapabilities.codecs.length < originalCodecsCount) {
    warnings.push(`Filtered ${originalCodecsCount - rtpCapabilities.codecs.length} invalid codecs`);
  }

  // Ensure headerExtensions array exists
  if (!rtpCapabilities.headerExtensions) {
    rtpCapabilities.headerExtensions = [];
    warnings.push('No headerExtensions found in RTP capabilities (normal for consumer mode)');
  } else if (!Array.isArray(rtpCapabilities.headerExtensions)) {
    // Convert object to array if needed
    if (typeof rtpCapabilities.headerExtensions === 'object') {
      rtpCapabilities.headerExtensions = Object.values(rtpCapabilities.headerExtensions);
      warnings.push('Converted headerExtensions from object to array');
    } else {
      throw new Error('Invalid RTP capabilities: headerExtensions must be an array');
    }
  }

  // 🔥 CRITICAL FIX: Validate and filter header extensions
  // The mediasoup client requires each header extension to have a valid 'kind' ('audio' or 'video')
  const originalHeaderExtensionsCount = rtpCapabilities.headerExtensions.length;
  rtpCapabilities.headerExtensions = rtpCapabilities.headerExtensions.filter((ext: any) => {
    // Check if extension has valid kind property
    if (!ext.kind || (ext.kind !== 'audio' && ext.kind !== 'video')) {
      warnings.push(`Header extension with invalid kind filtered: ${ext.uri || 'unknown'} (kind: ${ext.kind || 'missing'})`);
      return false;
    }
    // Also ensure required properties exist
    if (!ext.uri) {
      warnings.push(`Header extension missing uri, filtering out`);
      return false;
    }
    if (ext.id === undefined || ext.id === null) {
      warnings.push(`Header extension missing id, filtering out`);
      return false;
    }
    return true;
  });

  if (rtpCapabilities.headerExtensions.length < originalHeaderExtensionsCount) {
    warnings.push(`Filtered ${originalHeaderExtensionsCount - rtpCapabilities.headerExtensions.length} invalid header extensions`);
  }

  // Ensure fecMechanisms array exists (optional)
  if (!rtpCapabilities.fecMechanisms) {
    rtpCapabilities.fecMechanisms = [];
  } else if (!Array.isArray(rtpCapabilities.fecMechanisms)) {
    rtpCapabilities.fecMechanisms = [];
    warnings.push('fecMechanisms was not an array, reset to empty array');
  }

  // Log validation results
  if (warnings.length > 0) {
    console.warn('⚠️ RTP Capabilities Validation Warnings:', warnings);
  }
  if (errors.length > 0) {
    console.error('❌ RTP Capabilities Validation Errors:', errors);
  }

  return rtpCapabilities as RtpCapabilities;
}

/**
 * Quick validation check (returns boolean)
 */
export function isValidRtpCapabilities(rtpCapabilities: any): boolean {
  try {
    validateAndSanitizeRtpCapabilities(rtpCapabilities);
    return true;
  } catch {
    return false;
  }
}
