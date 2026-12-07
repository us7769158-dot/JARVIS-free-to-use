import type { RefObject } from "react";
import type { CameraFacing, VisionHighlight, VisionMode } from "../types/jarvis";

interface VisionOverlayProps {
  visionMode: VisionMode;
  cameraFacing: CameraFacing;
  videoRef: RefObject<HTMLVideoElement | null>;
  highlight: VisionHighlight | null;
  pendingShareSource: "screen" | "camera" | null;
  onConfirmStartShare: (source: "screen" | "camera") => void;
  onDismissSharePrompt: () => void;
}

export function VisionOverlay({
  visionMode,
  cameraFacing,
  videoRef,
  highlight,
  pendingShareSource,
  onConfirmStartShare,
  onDismissSharePrompt,
}: VisionOverlayProps) {
  const isActive = visionMode !== "off";
  const isMirroredFront = visionMode === "camera" && cameraFacing === "front";
  const highlightLeftPct = highlight
    ? (isMirroredFront ? 1 - highlight.x : highlight.x) * 100
    : 50;

  return (
    <>
      {isActive && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 text-xs font-medium text-red-500"
        >
          <span className="h-2 w-2 rounded-full bg-red-500" />
          <span>{visionMode === "camera" ? "camera visible" : "screen visible"}</span>
        </div>
      )}

      {/* Always keep <video> mounted in top-right PiP behind the sphere so frame capture & preview stay live */}
      <div
        className={`pointer-events-none fixed top-3 right-3 z-10 w-[28vw] max-w-[180px] overflow-hidden rounded-xl transition-opacity duration-200 ${
          isActive ? "opacity-85" : "opacity-0"
        }`}
      >
        <div className="relative w-full overflow-hidden rounded-xl">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`block h-auto max-h-[34dvh] w-full rounded-xl ${
              visionMode === "screen" ? "object-contain bg-black/60" : "object-cover"
            } ${isMirroredFront ? "scale-x-[-1]" : ""}`}
          />

          {/* Transparent overlay strictly over the shared video frame */}
          {isActive && highlight && (
            <div className="pointer-events-none absolute inset-0">
              <div
                style={{
                  left: `${highlightLeftPct}%`,
                  top: `${highlight.y * 100}%`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2"
              >
                <span className="absolute -inset-3 rounded-full border-2 border-white/80 animate-ping" />
                <span className="relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-white/15 shadow-[0_0_12px_rgba(255,255,255,0.7)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                </span>
                {highlight.label && (
                  <span
                    className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/85 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-md ${
                      highlight.y > 0.78 ? "bottom-8" : "top-8"
                    }`}
                  >
                    {highlight.label}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {pendingShareSource && !isActive && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vision-prompt-title"
          className="fixed inset-x-0 bottom-28 z-40 mx-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/15 bg-neutral-950/95 p-5 shadow-2xl backdrop-blur-md"
        >
          <h2
            id="vision-prompt-title"
            className="text-sm font-semibold text-white"
          >
            {pendingShareSource === "screen" ? "Share Screen" : "Share Camera"}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-white/70">
            {pendingShareSource === "screen"
              ? "Tap below to choose a screen, window, or tab to share with JARVIS."
              : "Tap below to share your camera view with JARVIS."}
          </p>
          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              onClick={onDismissSharePrompt}
              className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-white/90 transition-colors hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirmStartShare(pendingShareSource)}
              className="min-h-[44px] flex-1 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition-opacity hover:opacity-90"
            >
              {pendingShareSource === "screen" ? "Share Screen" : "Use Camera"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
