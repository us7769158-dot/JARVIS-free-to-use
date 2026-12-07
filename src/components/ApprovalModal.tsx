import { ExternalLink, ShieldAlert, X } from "lucide-react";
import type { BlockedUrlPrompt, PendingAction } from "../types/jarvis";

interface ApprovalModalProps {
  pendingAction: PendingAction | null;
  onApproveAction: (action: PendingAction) => void;
  onRejectAction: (action: PendingAction) => void;
  needsGmailAuth: boolean;
  isSigningIn: boolean;
  gmailAuthError: string | null;
  onSignInGoogle: () => void;
  onCancelGmailAuth: () => void;
  blockedUrl: BlockedUrlPrompt | null;
  onDismissBlockedUrl: () => void;
}

export function ApprovalModal({
  pendingAction,
  onApproveAction,
  onRejectAction,
  needsGmailAuth,
  isSigningIn,
  gmailAuthError,
  onSignInGoogle,
  onCancelGmailAuth,
  blockedUrl,
  onDismissBlockedUrl,
}: ApprovalModalProps) {
  if (pendingAction) {
    const isExternalLink = Boolean(
      pendingAction.href && pendingAction.href.startsWith("https://")
    );
    const canExecute = !pendingAction.readOnlyBlocked;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="approval-title"
        className="fixed inset-x-0 bottom-28 z-40 mx-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/15 bg-neutral-950/95 p-5 shadow-2xl backdrop-blur-md"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-white/80" />
          <div className="min-w-0 flex-1">
            <h2
              id="approval-title"
              className="text-sm font-semibold text-white"
            >
              {pendingAction.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-white/70">
              {pendingAction.detail}
            </p>
            {pendingAction.recipient && (
              <p className="mt-2 text-xs text-white/90">
                To: {pendingAction.recipient}
              </p>
            )}
            {pendingAction.messagePreview && (
              <p className="mt-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/90">
                {pendingAction.messagePreview}
              </p>
            )}
            {pendingAction.spokenConfirmed && canExecute && (
              <p className="mt-2 text-[11px] text-emerald-400">
                Voice confirmation received. Tap Approve to proceed.
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onRejectAction(pendingAction)}
            className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-white/90 transition-colors hover:bg-white/10"
          >
            Reject
          </button>

          {canExecute && pendingAction.href ? (
            <a
              href={pendingAction.href}
              target={isExternalLink ? "_blank" : undefined}
              rel={isExternalLink ? "noopener noreferrer" : undefined}
              onClick={() => onApproveAction(pendingAction)}
              className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition-opacity hover:opacity-90"
            >
              Approve
            </a>
          ) : canExecute ? (
            <button
              type="button"
              onClick={() => onApproveAction(pendingAction)}
              className="min-h-[44px] flex-1 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition-opacity hover:opacity-90"
            >
              Approve
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (needsGmailAuth) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gmail-auth-title"
        className="fixed inset-x-0 bottom-28 z-40 mx-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/15 bg-neutral-950/95 p-5 shadow-2xl backdrop-blur-md"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="gmail-auth-title"
              className="text-sm font-semibold text-white"
            >
              Connect Gmail (Read-Only)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-white/70">
              Sign in with Google so JARVIS can search, read, and summarize your
              emails.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelGmailAuth}
            aria-label="Cancel Gmail sign-in"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {gmailAuthError && (
          <p className="mt-2.5 text-xs text-red-400">{gmailAuthError}</p>
        )}

        <div className="mt-4">
          <button
            type="button"
            disabled={isSigningIn}
            onClick={onSignInGoogle}
            className="gsi-material-button"
          >
            <div className="gsi-material-button-state" />
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: "block" }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents">
                {isSigningIn ? "Signing in..." : "Sign in with Google"}
              </span>
            </div>
          </button>
        </div>
      </div>
    );
  }

  if (blockedUrl) {
    return (
      <div className="fixed inset-x-0 bottom-28 z-40 mx-auto flex w-[calc(100%-2rem)] max-w-sm items-center justify-between gap-3 rounded-2xl border border-white/15 bg-neutral-950/95 px-4 py-3 shadow-2xl backdrop-blur-md">
        <a
          href={blockedUrl.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onDismissBlockedUrl}
          className="flex min-h-[44px] flex-1 items-center gap-2 text-xs font-medium text-white hover:underline"
        >
          <ExternalLink className="h-4 w-4 shrink-0 text-white/75" />
          <span className="truncate">Open {blockedUrl.label}</span>
        </a>
        <button
          type="button"
          onClick={onDismissBlockedUrl}
          aria-label="Dismiss link"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return null;
}
