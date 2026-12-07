import { Check, X } from "lucide-react";
import type { AccessGrants, AccessKind } from "../lib/accessGrants";

interface AccessOverlayProps {
  open: boolean;
  grants: AccessGrants;
  busyKind: AccessKind | null;
  errorText: string | null;
  onSelectAccess: (kind: AccessKind) => void;
  onClose: () => void;
}

const ACCESS_ITEMS: Array<{ kind: AccessKind; label: string }> = [
  { kind: "email", label: "Email" },
  { kind: "contacts", label: "Contacts" },
  { kind: "browser", label: "Browser" },
  { kind: "microphone", label: "Microphone" },
  { kind: "camera", label: "Camera" },
];

export function AccessOverlay({
  open,
  grants,
  busyKind,
  errorText,
  onSelectAccess,
  onClose,
}: AccessOverlayProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-overlay-title"
      className="fixed inset-x-0 bottom-28 z-40 mx-auto w-[calc(100%-2rem)] max-w-xs rounded-2xl border border-white/15 bg-black p-4 shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 pb-3">
        <h2
          id="access-overlay-title"
          className="text-sm font-semibold text-white"
        >
          Give Access
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close access overlay"
          className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {errorText && (
        <p className="mb-3 text-xs leading-snug text-red-400">{errorText}</p>
      )}

      <div className="flex flex-col gap-2">
        {ACCESS_ITEMS.map(({ kind, label }) => {
          const isGranted = grants[kind];
          const isBusy = busyKind === kind;
          return (
            <button
              key={kind}
              type="button"
              disabled={busyKind !== null}
              onClick={() => onSelectAccess(kind)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition-opacity hover:opacity-90 active:scale-[0.99] disabled:opacity-60"
            >
              <span>{isBusy ? `Connecting ${label}...` : label}</span>
              {isGranted && (
                <span className="flex items-center gap-1 text-[11px] font-medium text-black/70">
                  <Check className="h-3.5 w-3.5" />
                  Connected
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
