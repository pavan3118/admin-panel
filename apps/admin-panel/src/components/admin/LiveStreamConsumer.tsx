/**
 * LEGACY WEBRTC / MEDIASOUP SFU — DISABLED (Replaced by ZEGOCLOUD)
 *
 * This component was the MediaSoup consumer for the Admin Panel. It is now a thin wrapper
 * around LiveSosView (ZEGOCLOUD UI Kit viewer-only). Same props interface for backward
 * compatibility (e.g. test-live-stream page); videoRef and producer IDs are ignored.
 */

import React from 'react';
import LiveSosView from './LiveSosView';

export interface LiveStreamConsumerProps {
  sosId: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  audioProducerId?: string;
  videoProducerId?: string;
  onClose?: () => void;
}

/**
 * Wrapper that delegates to ZEGOCLOUD LiveSosView. Admin is viewer-only (no camera/mic).
 */
export default function LiveStreamConsumer({
  sosId,
  videoRef: _videoRef,
  audioProducerId: _audioProducerId,
  videoProducerId: _videoProducerId,
  onClose,
}: LiveStreamConsumerProps) {
  if (!sosId?.trim()) {
    return (
      <div className="flex items-center justify-center min-h-[300px] bg-black rounded-lg text-gray-400">
        <p>No SOS selected</p>
      </div>
    );
  }

    return (
    <LiveSosView
      sosId={sosId}
      onClose={onClose}
      label={`SOS ${sosId}`}
    />
  );
}
