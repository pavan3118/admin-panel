/**
 * Handler that can force TURN relay or allow all (for diagnosis/auto-switch).
 *
 * - relay: Only relay candidates (TURN). Use when relay works.
 * - all: Direct + relay. If relay fails, auto-switch tries "all" as fallback.
 */
export type IceTransportPolicy = 'relay' | 'all';

import * as mediasoupClient from 'mediasoup-client';

type HandlerFactory = {
  name: string;
  factory: (options: unknown) => unknown;
  getNativeRtpCapabilities: () => Promise<unknown>;
  getNativeSctpCapabilities: () => Promise<unknown>;
};

function getBuiltInFactory(): HandlerFactory {
  const name = mediasoupClient.detectDevice();
  if (!name) {
    throw new Error('Device not supported');
  }
  try {
    // Vite/browser: require may be unavailable; use sync only when require exists
    switch (name) {
      case 'Chrome111': {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const M = require('mediasoup-client/lib/handlers/Chrome111');
        return M.Chrome111.createFactory();
      }
      case 'Chrome74': {
        const M = require('mediasoup-client/lib/handlers/Chrome74');
        return M.Chrome74.createFactory();
      }
      case 'Firefox120': {
        const M = require('mediasoup-client/lib/handlers/Firefox120');
        return M.Firefox120.createFactory();
      }
      case 'Safari12': {
        const M = require('mediasoup-client/lib/handlers/Safari12');
        return M.Safari12.createFactory();
      }
      case 'ReactNative106': {
        const M = require('mediasoup-client/lib/handlers/ReactNative106');
        return M.ReactNative106.createFactory();
      }
      default:
        throw new Error(`Unknown handler: ${name}`);
    }
  } catch {
    throw new Error(`Relay handler: could not load handler "${name}". Use createRelayOnlyHandlerFactoryAsync() in browser.`);
  }
}

/** Async version using dynamic import (use in browser/Vite when require is not available). */
export async function createRelayOnlyHandlerFactoryAsync(
  policy: IceTransportPolicy = 'relay'
): Promise<NonNullable<ConstructorParameters<typeof mediasoupClient.Device>[0]>['handlerFactory']> {
  const name = mediasoupClient.detectDevice();
  if (!name) {
    throw new Error('Device not supported');
  }
  let base: HandlerFactory;
  switch (name) {
    case 'Chrome111':
      base = (await import('mediasoup-client/handlers/Chrome111')).Chrome111.createFactory();
      break;
    case 'Chrome74':
      base = (await import('mediasoup-client/handlers/Chrome74')).Chrome74.createFactory();
      break;
    case 'Firefox120':
      base = (await import('mediasoup-client/handlers/Firefox120')).Firefox120.createFactory();
      break;
    case 'Safari12':
      base = (await import('mediasoup-client/handlers/Safari12')).Safari12.createFactory();
      break;
    case 'ReactNative106':
      base = (await import('mediasoup-client/handlers/ReactNative106')).ReactNative106.createFactory();
      break;
    default:
      throw new Error(`Unknown handler: ${name}`);
  }
  return {
    name: base.name,
    factory: (options: unknown) => {
      const opts = typeof options === 'object' && options !== null ? (options as Record<string, unknown>) : {};
      const forced = {
        ...opts,
        iceTransportPolicy: policy,
        iceCandidatePoolSize: 10,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
        additionalSettings: {
          ...(opts?.additionalSettings && typeof opts.additionalSettings === 'object' ? (opts.additionalSettings as object) : {}),
          iceTransportPolicy: policy,
          iceCandidatePoolSize: 10,
          bundlePolicy: 'max-bundle',
          rtcpMuxPolicy: 'require',
        },
      };
      if (typeof console !== 'undefined' && console.log) {
        console.log(`🧊 [Relay handler] Creating RTCPeerConnection with iceTransportPolicy: ${policy}, iceCandidatePoolSize: 10`);
      }
      return base.factory(forced);
    },
    getNativeRtpCapabilities: base.getNativeRtpCapabilities,
    getNativeSctpCapabilities: base.getNativeSctpCapabilities,
  } as NonNullable<ConstructorParameters<typeof mediasoupClient.Device>[0]>['handlerFactory'];
}

/**
 * Returns a handler factory that forces iceTransportPolicy when
 * creating the RTCPeerConnection. Use this when creating the Device.
 */
export function createRelayOnlyHandlerFactory(policy: IceTransportPolicy = 'relay') {
  const base = getBuiltInFactory();
  return {
    name: base.name,
    factory: (options: unknown) => {
      const opts = typeof options === 'object' && options !== null ? (options as Record<string, unknown>) : {};
      const forced = {
        ...opts,
        iceTransportPolicy: policy,
        iceCandidatePoolSize: 10,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
        additionalSettings: {
          ...(opts?.additionalSettings && typeof opts.additionalSettings === 'object' ? (opts.additionalSettings as object) : {}),
          iceTransportPolicy: policy,
          iceCandidatePoolSize: 10,
          bundlePolicy: 'max-bundle',
          rtcpMuxPolicy: 'require',
        },
      };
      if (typeof console !== 'undefined' && console.log) {
        console.log(`🧊 [Relay handler] Creating RTCPeerConnection with iceTransportPolicy: ${policy}, iceCandidatePoolSize: 10`);
      }
      return base.factory(forced);
    },
    getNativeRtpCapabilities: base.getNativeRtpCapabilities,
    getNativeSctpCapabilities: base.getNativeSctpCapabilities,
  } as ConstructorParameters<typeof mediasoupClient.Device>[0] extends { handlerFactory?: infer H } ? H : never;
}
