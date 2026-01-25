/**
 * StableVideo - A video element that NEVER unmounts
 * 
 * 🔥 CRITICAL: This component exists to ensure the <video> DOM node
 * is created ONCE and persists for the entire page lifetime.
 * 
 * WebRTC MediaStreams bind to DOM nodes. If React unmounts/remounts
 * the video element, the stream is killed and play() promises abort.
 */

import { forwardRef } from "react";

export const StableVideo = forwardRef<HTMLVideoElement>((_, ref) => (
  <video
    ref={ref}
    muted
    autoPlay
    playsInline
    className="w-full h-auto min-h-[500px] max-h-[800px] object-contain"
    style={{
      width: "100%",
      height: "auto",
      minHeight: "500px",
      maxHeight: "800px",
      background: "black"
    }}
  />
));

StableVideo.displayName = "StableVideo";
