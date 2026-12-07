import { useCallback, useEffect, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Mail,
  MessageSquare,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
} from "lucide-react";
import { AccessOverlay } from "./components/AccessOverlay";
import { ApprovalModal } from "./components/ApprovalModal";
import { ChatPanel, type ChatImageAttachment } from "./components/ChatPanel";
import { HiddenActivityDrawer } from "./components/HiddenActivityDrawer";
import { HoloSphere } from "./components/HoloSphere";
import { VisionOverlay } from "./components/VisionOverlay";
import {
  type AccessGrants,
  type AccessKind,
  loadAccessGrants,
  saveAccessGrant,
} from "./lib/accessGrants";
import { VoiceAudioEngine } from "./lib/audio";
import {
  clearChatHistoryStorage,
  loadChatHistory,
  loadSpeakerPreference,
  saveChatHistory,
  saveSpeakerPreference,
} from "./lib/chatStorage";
import {
  deleteContactByName,
  findContactsByName,
  loadContacts,
  normalizePhoneDigits,
  normalizeWhatsAppDigits,
  pickContactsFromDevice,
  upsertContact,
} from "./lib/contacts";
import {
  findGmailAttachments,
  findUrgentGmailMessages,
  GmailAuthRequiredError,
  hasGmailToken,
  initGmailAuth,
  readGmailMessage,
  searchGmailMessages,
  signInWithGoogleForGmail,
  signOutGmail,
} from "./lib/gmailAuth";
import {
  deleteMemory,
  loadMemories,
  loadRecentTopics,
  normalizeEmotion,
  saveConversationTopic,
  searchMemories,
  upsertMemory,
} from "./lib/memory";
import type {
  ActivityEntry,
  BlockedUrlPrompt,
  CameraFacing,
  ChatMessage,
  Contact,
  JarvisEmotion,
  JarvisState,
  MemoryEntry,
  PendingAction,
  RecentConversationSummary,
  VisionHighlight,
  VisionMode,
} from "./types/jarvis";

function findInAppInteractiveElement(description: string): {
  element: HTMLElement;
  label: string;
} | null {
  const query = description.trim().toLowerCase();
  if (!query) return null;

  const stopWords = new Set(["the", "a", "an", "button", "link", "tap", "click", "press", "on"]);
  const tokens = query
    .split(/[\s,._-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !stopWords.has(t));

  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>("#root button, #root a, #root [role='button']")
  );

  let bestEl: HTMLElement | null = null;
  let bestLabel = "";
  let bestScore = 0;

  for (const el of candidates) {
    if (el.getAttribute("aria-hidden") === "true" || el.tabIndex === -1) continue;
    if ((el as HTMLButtonElement).disabled) continue;
    if (el.closest("[role='dialog']")) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    const ariaLabel = el.getAttribute("aria-label") || "";
    const title = el.getAttribute("title") || "";
    const text = el.textContent || "";
    const label = (ariaLabel || text || title).trim();
    const haystack = `${ariaLabel} ${title} ${text}`.toLowerCase();
    if (!haystack.trim()) continue;

    let score = 0;
    if (haystack.includes(query)) score += 10;
    for (const token of tokens) {
      if (haystack.includes(token)) score += 3;
      if (
        (token === "eye" || token === "vision" || token === "screen" || token === "camera") &&
        (haystack.includes("share screen") || haystack.includes("stop sharing"))
      ) {
        score += 4;
      }
      if (
        (token === "call" || token === "phone" || token === "hang" || token === "end") &&
        (haystack.includes("call") || haystack.includes("hang up"))
      ) {
        score += 4;
      }
      if (
        (token === "mail" || token === "email" || token === "gmail") &&
        (haystack.includes("email") || haystack.includes("gmail"))
      ) {
        score += 4;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
      bestLabel = label;
    }
  }

  return bestEl && bestScore > 0 ? { element: bestEl, label: bestLabel } : null;
}

function formatTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function sanitizeForLog(args: Record<string, unknown>): string {
  const safe: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(args)) {
    const lower = key.toLowerCase();
    if (
      lower.includes("token") ||
      lower.includes("password") ||
      lower.includes("secret") ||
      lower.includes("auth")
    ) {
      continue;
    }
    safe[key] =
      typeof val === "string" && val.length > 120
        ? `${val.slice(0, 117)}...`
        : val;
  }
  return Object.entries(safe)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
}

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

type GeminiWirePart = {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
  thoughtSignature?: string;
};

type GeminiWireContent = {
  role: "user" | "model";
  parts: GeminiWirePart[];
};

export default function App() {
  const [jarvisState, setJarvisState] = useState<JarvisState>("idle");
  const [inCall, setInCall] = useState(false);
  const [caption, setCaption] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null
  );
  const [blockedUrl, setBlockedUrl] = useState<BlockedUrlPrompt | null>(null);
  const [needsGmailAuth, setNeedsGmailAuth] = useState(false);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [gmailAuthError, setGmailAuthError] = useState<string | null>(null);
  const [gmailUserEmail, setGmailUserEmail] = useState<string | null>(null);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [contacts, setContacts] = useState<Contact[]>(() => loadContacts());
  const [memories, setMemories] = useState<MemoryEntry[]>(() => loadMemories());
  const [recentTopics, setRecentTopics] = useState<RecentConversationSummary[]>(
    () => loadRecentTopics()
  );
  const [jarvisEmotion, setJarvisEmotion] = useState<JarvisEmotion>("calm");
  const [visionMode, setVisionMode] = useState<VisionMode>("off");
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>("back");
  const [visionHighlight, setVisionHighlight] =
    useState<VisionHighlight | null>(null);
  const [pendingShareSource, setPendingShareSource] = useState<
    "screen" | "camera" | null
  >(null);
  const [accessGrants, setAccessGrants] = useState<AccessGrants>(() =>
    loadAccessGrants()
  );
  const [accessOverlayOpen, setAccessOverlayOpen] = useState(false);
  const [accessBusyKind, setAccessBusyKind] = useState<AccessKind | null>(null);
  const [accessErrorText, setAccessErrorText] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    loadChatHistory()
  );
  const [chatStreaming, setChatStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [speakerEnabled, setSpeakerEnabled] = useState<boolean>(() =>
    loadSpeakerPreference()
  );
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const audioEngineRef = useRef<VoiceAudioEngine | null>(null);
  const ttsCtxRef = useRef<AudioContext | null>(null);
  const ttsSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const inCallRef = useRef(false);
  const chatOpenRef = useRef(false);
  const sessionIdRef = useRef<string>("");
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const inputLevelRef = useRef(0);
  const activeTurnToolsRef = useRef(0);
  const isNewTurnRef = useRef(true);
  const pendingActionRef = useRef<PendingAction | null>(null);
  const pendingGmailToolRef = useRef<{
    callId: string;
    name: string;
    args: Record<string, unknown>;
  } | null>(null);
  const pendingAccessToolRef = useRef<{
    callId: string;
    name: string;
    args: Record<string, unknown>;
    kind: AccessKind;
  } | null>(null);
  const accessGrantsRef = useRef<AccessGrants>(accessGrants);
  const memoriesRef = useRef<MemoryEntry[]>(memories);
  const recentTopicsRef = useRef<RecentConversationSummary[]>(recentTopics);
  const jarvisEmotionRef = useRef<JarvisEmotion>(jarvisEmotion);
  const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);
  const speakerEnabledRef = useRef<boolean>(speakerEnabled);
  const voiceUserMsgIdRef = useRef<string | null>(null);
  const voiceAssistantMsgIdRef = useRef<string | null>(null);
  const sessionUserUtterancesRef = useRef<string[]>([]);
  const sessionAssistantLastRef = useRef<string>("");
  const currentUserTurnTextRef = useRef<string>("");
  const secretTapTimesRef = useRef<number[]>([]);
  const visionVideoRef = useRef<HTMLVideoElement | null>(null);
  const visionStreamRef = useRef<MediaStream | null>(null);
  const visionIntervalRef = useRef<number | null>(null);
  const visionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const visionModeRef = useRef<VisionMode>("off");
  const cameraFacingRef = useRef<CameraFacing>("back");
  const cameraDeviceIdRef = useRef<string | null>(null);
  const isSwitchingCameraRef = useRef(false);
  const highlightTimerRef = useRef<number | null>(null);
  const pendingTapElementRef = useRef<HTMLElement | null>(null);

  pendingActionRef.current = pendingAction;
  visionModeRef.current = visionMode;
  cameraFacingRef.current = cameraFacing;
  accessGrantsRef.current = accessGrants;
  memoriesRef.current = memories;
  recentTopicsRef.current = recentTopics;
  jarvisEmotionRef.current = jarvisEmotion;
  chatMessagesRef.current = chatMessages;
  speakerEnabledRef.current = speakerEnabled;
  chatOpenRef.current = chatOpen;

  const logActivity = useCallback(
    (
      id: string,
      toolName: string,
      args: Record<string, unknown>,
      status: ActivityEntry["status"],
      outcome?: string
    ) => {
      setActivities((prev) => {
        const existingIdx = prev.findIndex((item) => item.id === id);
        const entry: ActivityEntry = {
          id,
          timestamp: formatTime(),
          toolName,
          argsSummary: sanitizeForLog(args),
          status,
          outcome,
        };
        if (existingIdx >= 0) {
          const copy = [...prev];
          copy[existingIdx] = entry;
          return copy;
        }
        return [entry, ...prev].slice(0, 60);
      });
    },
    []
  );

  useEffect(() => {
    const unsubscribe = initGmailAuth((email, hasToken) => {
      setGmailUserEmail(email);
      setGmailConnected(hasToken);
    });
    return unsubscribe;
  }, []);

  // Track visualViewport height so on-screen mobile keyboard keeps chat & shrunk sphere visible
  useEffect(() => {
    const syncViewport = () => {
      const vv = window.visualViewport;
      const nextHeight = vv?.height ? Math.round(vv.height) : window.innerHeight;
      setViewportHeight(nextHeight > 0 ? nextHeight : null);
    };
    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", syncViewport);
    vv?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    window.addEventListener("orientationchange", syncViewport);
    return () => {
      vv?.removeEventListener("resize", syncViewport);
      vv?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      window.removeEventListener("orientationchange", syncViewport);
    };
  }, []);

  // Persist shared chat + voice transcript history
  useEffect(() => {
    saveChatHistory(chatMessages);
  }, [chatMessages]);

  // Secret keyboard shortcut (Ctrl/Cmd + Shift + L) for hidden activity drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setDrawerOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSecretTopTap = () => {
    const now = Date.now();
    const recent = secretTapTimesRef.current.filter((t) => now - t < 900);
    recent.push(now);
    secretTapTimesRef.current = recent;
    if (recent.length >= 3) {
      secretTapTimesRef.current = [];
      setDrawerOpen(true);
    }
  };

  const sendWsJson = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const grantAccessKind = useCallback(
    (kind: AccessKind): AccessGrants => {
      const next = saveAccessGrant(kind, true);
      accessGrantsRef.current = next;
      setAccessGrants(next);
      sendWsJson({ type: "access_grants", grants: next });
      return next;
    },
    [sendWsJson]
  );

  const syncVisionStateToServer = useCallback(
    (mode: VisionMode, facing: CameraFacing) => {
      const state =
        mode === "off"
          ? "none"
          : mode === "screen"
          ? "screen"
          : facing === "front"
          ? "camera_front"
          : "camera_back";
      sendWsJson({ type: "vision_state", state });
    },
    [sendWsJson]
  );

  const stopVisionShare = useCallback(
    (notifyModel = false) => {
      if (visionIntervalRef.current !== null) {
        clearInterval(visionIntervalRef.current);
        visionIntervalRef.current = null;
      }
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      isSwitchingCameraRef.current = false;
      if (visionStreamRef.current) {
        for (const track of visionStreamRef.current.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
        visionStreamRef.current = null;
      }
      if (visionVideoRef.current) {
        visionVideoRef.current.srcObject = null;
      }
      visionCanvasRef.current = null;
      cameraDeviceIdRef.current = null;
      setVisionHighlight(null);
      setPendingShareSource(null);
      const wasActive = visionModeRef.current !== "off";
      visionModeRef.current = "off";
      setVisionMode("off");
      cameraFacingRef.current = "back";
      setCameraFacing("back");
      if (wasActive && inCallRef.current) {
        syncVisionStateToServer("off", "back");
        if (notifyModel) {
          sendWsJson({
            type: "client_event",
            text: "[Vision sharing has stopped and video tracks were released.]",
          });
        }
      }
    },
    [sendWsJson, syncVisionStateToServer]
  );

  const captureCurrentVisionFrame = useCallback((): {
    mimeType: string;
    base64: string;
  } | null => {
    if (visionModeRef.current === "off" || isSwitchingCameraRef.current) {
      return null;
    }
    const el = visionVideoRef.current;
    if (!el || el.videoWidth <= 0 || el.videoHeight <= 0) return null;

    const targetW = Math.min(768, el.videoWidth);
    const targetH = Math.max(
      1,
      Math.round((el.videoHeight / el.videoWidth) * targetW)
    );

    let canvas = visionCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement("canvas");
      visionCanvasRef.current = canvas;
    }
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // Capture raw unmirrored video pixels regardless of preview CSS mirroring
    ctx.drawImage(el, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx <= 0) return null;
    return { mimeType: "image/jpeg", base64: dataUrl.slice(commaIdx + 1) };
  }, []);

  const ensureVisionFrameLoop = useCallback(() => {
    if (visionIntervalRef.current !== null) {
      return;
    }

    const captureFrame = () => {
      if (
        !inCallRef.current ||
        wsRef.current?.readyState !== WebSocket.OPEN
      ) {
        return;
      }
      const frame = captureCurrentVisionFrame();
      if (frame) {
        wsRef.current.send(JSON.stringify({ type: "video", data: frame.base64 }));
      }
    };

    visionIntervalRef.current = window.setInterval(captureFrame, 1000);
    window.setTimeout(captureFrame, 250);
  }, [captureCurrentVisionFrame]);

  const attachVisionStream = useCallback(
    async (stream: MediaStream) => {
      visionStreamRef.current = stream;
      const trackSettings = stream.getVideoTracks()[0]?.getSettings();
      cameraDeviceIdRef.current = trackSettings?.deviceId ?? null;

      const videoEl = visionVideoRef.current;
      if (videoEl) {
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.autoplay = true;
        videoEl.srcObject = stream;
        try {
          await videoEl.play();
        } catch {
          // AutoPlay muted video fallback
        }
      }

      for (const track of stream.getVideoTracks()) {
        track.addEventListener("ended", () => {
          if (
            visionStreamRef.current === stream &&
            !isSwitchingCameraRef.current
          ) {
            stopVisionShare(true);
          }
        });
      }
    },
    [stopVisionShare]
  );

  const acquireCameraStream = useCallback(
    async (facing: CameraFacing): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        return null;
      }
      const idealMode = facing === "front" ? "user" : "environment";
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: idealMode } },
        });
      } catch {
        // Fallback: enumerate video inputs and match by label or first/last device
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter((d) => d.kind === "videoinput");
          if (videoInputs.length === 0) {
            return null;
          }
          const keyword = facing === "front" ? "front" : "back";
          const altKeyword = facing === "front" ? "user" : "rear";
          const matched =
            videoInputs.find((d) => {
              const lbl = d.label.toLowerCase();
              return lbl.includes(keyword) || lbl.includes(altKeyword);
            }) ||
            (facing === "front"
              ? videoInputs[0]
              : videoInputs[videoInputs.length - 1]);

          if (!matched?.deviceId) {
            return null;
          }
          return await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: matched.deviceId } },
          });
        } catch {
          return null;
        }
      }
    },
    []
  );

  const switchCamera = useCallback(
    async (
      requestedFacing: string
    ): Promise<
      | { ok: true; activeCamera: CameraFacing }
      | {
          ok: false;
          status?: string;
          unavailableCamera?: CameraFacing;
          keptPrevious?: boolean;
          previousMode?: VisionMode;
          previousFacing?: CameraFacing;
          message: string;
        }
    > => {
      const normalized = requestedFacing.trim().toLowerCase();
      let targetFacing: CameraFacing;
      if (normalized === "flip" || normalized === "toggle" || !normalized) {
        targetFacing = cameraFacingRef.current === "front" ? "back" : "front";
      } else if (
        normalized.includes("front") ||
        normalized.includes("selfie") ||
        normalized === "user"
      ) {
        targetFacing = "front";
      } else {
        targetFacing = "back";
      }

      if (visionModeRef.current === "off") {
        setPendingShareSource("camera");
        return {
          ok: false,
          status: "awaiting_user_tap",
          message:
            "Camera sharing is not active yet. Ask the user to tap Use Camera or the eye button next to the call button first.",
        };
      }

      const prevMode = visionModeRef.current;
      const prevFacing = cameraFacingRef.current;
      const prevDeviceId = cameraDeviceIdRef.current;

      // If currently sharing screen, acquire camera first so screen share stays running if camera fails
      if (prevMode === "screen") {
        const newStream = await acquireCameraStream(targetFacing);
        if (!newStream) {
          return {
            ok: false,
            unavailableCamera: targetFacing,
            keptPrevious: true,
            previousMode: "screen",
            message: `The ${targetFacing} camera is unavailable. Keeping screen sharing active.`,
          };
        }
        isSwitchingCameraRef.current = true;
        if (visionStreamRef.current) {
          for (const track of visionStreamRef.current.getTracks()) {
            try {
              track.stop();
            } catch {
              // ignore
            }
          }
          visionStreamRef.current = null;
        }
        setVisionHighlight(null);
        visionModeRef.current = "camera";
        setVisionMode("camera");
        cameraFacingRef.current = targetFacing;
        setCameraFacing(targetFacing);
        await attachVisionStream(newStream);
        isSwitchingCameraRef.current = false;
        ensureVisionFrameLoop();
        if (inCallRef.current) {
          syncVisionStateToServer("camera", targetFacing);
        }
        return { ok: true, activeCamera: targetFacing };
      }

      // Camera -> Camera: stop & release current video tracks first, then open new camera
      isSwitchingCameraRef.current = true;
      if (visionStreamRef.current) {
        for (const track of visionStreamRef.current.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
        visionStreamRef.current = null;
      }

      const nextStream = await acquireCameraStream(targetFacing);
      if (nextStream) {
        setVisionHighlight(null);
        visionModeRef.current = "camera";
        setVisionMode("camera");
        cameraFacingRef.current = targetFacing;
        setCameraFacing(targetFacing);
        await attachVisionStream(nextStream);
        isSwitchingCameraRef.current = false;
        ensureVisionFrameLoop();
        if (inCallRef.current) {
          syncVisionStateToServer("camera", targetFacing);
        }
        return { ok: true, activeCamera: targetFacing };
      }

      // New camera failed — restore the previous camera so it keeps running
      let restoredStream: MediaStream | null = null;
      if (prevDeviceId && navigator.mediaDevices?.getUserMedia) {
        try {
          restoredStream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: prevDeviceId } },
          });
        } catch {
          restoredStream = null;
        }
      }
      if (!restoredStream) {
        restoredStream = await acquireCameraStream(prevFacing);
      }

      if (restoredStream) {
        visionModeRef.current = "camera";
        setVisionMode("camera");
        cameraFacingRef.current = prevFacing;
        setCameraFacing(prevFacing);
        await attachVisionStream(restoredStream);
        isSwitchingCameraRef.current = false;
        ensureVisionFrameLoop();
        if (inCallRef.current) {
          syncVisionStateToServer("camera", prevFacing);
        }
        return {
          ok: false,
          unavailableCamera: targetFacing,
          keptPrevious: true,
          previousMode: "camera",
          previousFacing: prevFacing,
          message: `The ${targetFacing} camera is unavailable. Keeping the ${prevFacing} camera running.`,
        };
      }

      isSwitchingCameraRef.current = false;
      stopVisionShare(false);
      return {
        ok: false,
        unavailableCamera: targetFacing,
        keptPrevious: false,
        message: `The ${targetFacing} camera is unavailable and the previous camera could not be restored.`,
      };
    },
    [
      acquireCameraStream,
      attachVisionStream,
      ensureVisionFrameLoop,
      stopVisionShare,
      syncVisionStateToServer,
    ]
  );

  const startScreenShare = useCallback(async () => {
    if (!inCallRef.current && !chatOpenRef.current) {
      setErrorMsg("Start a call or open chat to share your screen.");
      return;
    }

    setPendingShareSource(null);
    setErrorMsg(null);

    if (typeof navigator.mediaDevices?.getDisplayMedia !== "function") {
      setErrorMsg("Screen sharing is not supported in this browser.");
      if (inCallRef.current) {
        sendWsJson({
          type: "client_event",
          text: '[Screen sharing is unsupported in this browser. Say out loud: "Sir, this browser does not allow screen sharing. It works in Chrome or Edge on a computer." Then offer to use the camera instead.]',
        });
      } else {
        setChatError(
          "This browser does not allow screen sharing. Use Chrome or Edge on desktop, or tap the eye icon for camera."
        );
      }
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    } catch {
      const msg = "Screen sharing was cancelled or permission was denied.";
      setErrorMsg(msg);
      if (inCallRef.current) {
        sendWsJson({
          type: "client_event",
          text: `[${msg} Inform the user briefly and honestly.]`,
        });
      }
      return;
    }

    if (!inCallRef.current && !chatOpenRef.current) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      return;
    }

    stopVisionShare(false);
    visionModeRef.current = "screen";
    setVisionMode("screen");
    cameraFacingRef.current = "back";
    setCameraFacing("back");
    await attachVisionStream(stream);
    ensureVisionFrameLoop();
    if (inCallRef.current) {
      syncVisionStateToServer("screen", "back");
      sendWsJson({
        type: "client_event",
        text: "[Vision active: Screen sharing is now active. Tell the user aloud in one short sentence that screen sharing is active.]",
      });
    }
  }, [
    attachVisionStream,
    ensureVisionFrameLoop,
    sendWsJson,
    stopVisionShare,
    syncVisionStateToServer,
  ]);

  const startCameraShare = useCallback(async () => {
    if (!inCallRef.current && !chatOpenRef.current) {
      setErrorMsg("Start a call or open chat to share your camera.");
      return;
    }

    setPendingShareSource(null);
    setErrorMsg(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg("Camera capture is not supported in this browser.");
      return;
    }

    const stream = await acquireCameraStream("back");
    if (!stream) {
      const msg = "Could not access camera.";
      setErrorMsg(msg);
      if (inCallRef.current) {
        sendWsJson({
          type: "client_event",
          text: `[Vision capture failed: ${msg}. Inform the user honestly.]`,
        });
      }
      return;
    }

    if (!inCallRef.current && !chatOpenRef.current) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      return;
    }

    stopVisionShare(false);
    visionModeRef.current = "camera";
    setVisionMode("camera");
    cameraFacingRef.current = "back";
    setCameraFacing("back");
    grantAccessKind("camera");
    await attachVisionStream(stream);
    ensureVisionFrameLoop();
    if (inCallRef.current) {
      syncVisionStateToServer("camera", "back");
      sendWsJson({
        type: "client_event",
        text: "[Vision active: Rear camera mode is now active. Tell the user aloud in one short sentence that rear camera mode is active.]",
      });
    }
  }, [
    acquireCameraStream,
    attachVisionStream,
    ensureVisionFrameLoop,
    grantAccessKind,
    sendWsJson,
    stopVisionShare,
    syncVisionStateToServer,
  ]);

  const syncStateToListeningOrSpeaking = useCallback(() => {
    if (!inCallRef.current) {
      setJarvisState("idle");
      return;
    }
    if (audioEngineRef.current?.hasActiveOutput()) {
      setJarvisState("speaking");
    } else if (activeTurnToolsRef.current > 0) {
      setJarvisState("thinking");
    } else {
      setJarvisState("listening");
    }
  }, []);

  const unlockTtsAudioContext = useCallback((): AudioContext | null => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ttsCtxRef.current || ttsCtxRef.current.state === "closed") {
      ttsCtxRef.current = new AudioCtx();
    }
    if (ttsCtxRef.current.state === "suspended") {
      void ttsCtxRef.current.resume().catch(() => {
        // ignore
      });
    }
    return ttsCtxRef.current;
  }, []);

  const stopTtsPlayback = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (ttsSourceRef.current) {
      try {
        ttsSourceRef.current.onended = null;
        ttsSourceRef.current.stop();
        ttsSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      ttsSourceRef.current = null;
    }
    if (!inCallRef.current) {
      setJarvisState("idle");
    }
  }, []);

  const speakTextWithGeminiTts = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || !speakerEnabledRef.current) return;

      stopTtsPlayback();
      const abortController = new AbortController();
      ttsAbortRef.current = abortController;

      const ctx = unlockTtsAudioContext();
      if (!ctx) return;

      for (let attempt = 0; attempt < 2; attempt++) {
        if (abortController.signal.aborted || !speakerEnabledRef.current) {
          return;
        }
        try {
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: clean,
              emotion: jarvisEmotionRef.current,
            }),
            signal: abortController.signal,
          });

          if (!res.ok) {
            const errBody = (await res.json().catch(() => ({}))) as {
              error?: string;
              retryable?: boolean;
            };
            if (attempt === 0 && (errBody.retryable ?? res.status >= 429)) {
              await new Promise((r) => window.setTimeout(r, 750));
              continue;
            }
            setChatError(errBody.error || "Voice reply temporarily unavailable.");
            return;
          }

          const data = (await res.json()) as { audioBase64?: string };
          if (!data.audioBase64 || abortController.signal.aborted) {
            return;
          }

          if (ctx.state === "suspended") {
            await ctx.resume().catch(() => {
              // ignore
            });
          }

          const rawBuffer = decodeBase64ToArrayBuffer(data.audioBase64);
          const audioBuffer = await ctx.decodeAudioData(rawBuffer.slice(0));
          if (abortController.signal.aborted || !speakerEnabledRef.current) {
            return;
          }

          const source = ctx.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(ctx.destination);
          ttsSourceRef.current = source;

          if (!inCallRef.current) {
            setJarvisState("speaking");
          }
          source.onended = () => {
            if (ttsSourceRef.current === source) {
              ttsSourceRef.current = null;
            }
            if (!inCallRef.current) {
              setJarvisState("idle");
            }
          };
          source.start(0);
          return;
        } catch (err) {
          if (abortController.signal.aborted) return;
          if (attempt === 0) {
            await new Promise((r) => window.setTimeout(r, 750));
            continue;
          }
          setChatError(
            err instanceof Error ? err.message : "Could not play spoken reply."
          );
        }
      }
    },
    [stopTtsPlayback, unlockTtsAudioContext]
  );

  const clearChat = useCallback(() => {
    stopTtsPlayback();
    chatMessagesRef.current = [];
    setChatMessages([]);
    clearChatHistoryStorage();
    setChatError(null);
    setCaption("");
    voiceUserMsgIdRef.current = null;
    voiceAssistantMsgIdRef.current = null;
    sendWsJson({ type: "chat_history", messages: [] });
  }, [sendWsJson, stopTtsPlayback]);

  const runGmailOperation = useCallback(
    async (
      name: string,
      args: Record<string, unknown>
    ): Promise<Record<string, unknown>> => {
      if (name === "search_emails") {
        const query = String(args.query || "in:inbox");
        const maxResults = Number(args.max_results ?? args.maxResults) || 5;
        return await searchGmailMessages(query, maxResults);
      }
      if (name === "read_email" || name === "summarize_email") {
        const messageId = String(args.id ?? args.messageId ?? "");
        return await readGmailMessage(messageId);
      }
      if (name === "find_urgent") {
        return await findUrgentGmailMessages();
      }
      if (name === "find_attachments") {
        const query = String(args.query || "");
        return await findGmailAttachments(query);
      }
      return {};
    },
    []
  );

  const executeGmailTool = useCallback(
    async (
      callId: string,
      name: string,
      args: Record<string, unknown>
    ): Promise<Record<string, unknown>> => {
      activeTurnToolsRef.current += 1;
      setJarvisState("thinking");
      console.log("[JARVIS Gmail Tool]", name, sanitizeForLog(args));
      logActivity(callId, name, args, "running");

      try {
        const result = await runGmailOperation(name, args);
        setErrorMsg(null);
        logActivity(callId, name, args, "done", "Gmail read completed");
        return result;
      } catch (err) {
        if (err instanceof GmailAuthRequiredError) {
          setErrorMsg(err.message);
          setGmailAuthError(err.message);
          if (err.canReconnect) {
            pendingGmailToolRef.current = { callId, name, args };
            setNeedsGmailAuth(true);
          }
          logActivity(
            callId,
            name,
            args,
            err.canReconnect ? "awaiting_confirmation" : "error",
            err.message
          );
          return {
            ok: false,
            errorCode: err.code,
            error: err.message,
            instruction:
              "Say what happened out loud in one short sentence and offer to reconnect their email.",
          };
        }
        const message =
          err instanceof Error ? err.message : "Gmail request failed";
        setErrorMsg(message);
        logActivity(callId, name, args, "error", message);
        return {
          ok: false,
          error: message,
          instruction:
            "Say what happened out loud in one short sentence and offer to reconnect.",
        };
      } finally {
        activeTurnToolsRef.current = Math.max(0, activeTurnToolsRef.current - 1);
        syncStateToListeningOrSpeaking();
      }
    },
    [logActivity, runGmailOperation, syncStateToListeningOrSpeaking]
  );

  const openSafeBrowserUrl = useCallback(
    (safeUrl: string, label: string): { openedInNewTab: boolean } => {
      const opened = window.open(safeUrl, "_blank", "noopener,noreferrer");
      if (!opened) {
        setBlockedUrl({ url: safeUrl, label });
        return { openedInNewTab: false };
      }
      return { openedInNewTab: true };
    },
    []
  );

  const executeTool = useCallback(
    async (
      callId: string,
      name: string,
      args: Record<string, unknown>
    ): Promise<Record<string, unknown>> => {
      if (name === "clear_chat") {
        clearChat();
        logActivity(callId, name, args, "done", "Cleared shared chat history");
        return {
          ok: true,
          cleared: true,
          instruction: "Confirm briefly that the chat history has been cleared.",
        };
      }

      if (name === "give_access") {
        setAccessErrorText(null);
        setAccessOverlayOpen(true);
        logActivity(
          callId,
          name,
          args,
          "awaiting_confirmation",
          "Opened Give Access overlay"
        );
        return {
          ok: true,
          status: "overlay_open",
          grants: accessGrantsRef.current,
          instruction:
            "Tell the user briefly that the Give Access buttons (Email, Contacts, Browser, Microphone, Camera) are now on screen.",
        };
      }

      if (name === "web_search") {
        if (!accessGrantsRef.current.browser) {
          pendingAccessToolRef.current = {
            callId,
            name,
            args,
            kind: "browser",
          };
          setAccessErrorText(null);
          setAccessOverlayOpen(true);
          logActivity(
            callId,
            name,
            args,
            "awaiting_confirmation",
            "Waiting for Browser access"
          );
          return {
            ok: false,
            status: "awaiting_access",
            missingAccess: "browser",
            instruction:
              "Ask the user briefly to tap Browser in the Give Access overlay on screen before searching the web.",
          };
        }
        return {
          ok: false,
          error: "Browser access was just updated; please run web_search again.",
        };
      }

      if (name === "open_url" || name === "search_site") {
        const rawUrl = String(args.url || "");
        const label = String(args.label || rawUrl);
        let safeUrl: string | null = null;
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol === "http:" || parsed.protocol === "https:") {
            safeUrl = parsed.toString();
          }
        } catch {
          safeUrl = null;
        }

        if (!safeUrl) {
          logActivity(callId, name, args, "error", "Blocked unsafe URL");
          return { error: "Only http and https URLs are allowed." };
        }

        if (!accessGrantsRef.current.browser) {
          pendingAccessToolRef.current = {
            callId,
            name,
            args: { ...args, url: safeUrl, label },
            kind: "browser",
          };
          setAccessErrorText(null);
          setAccessOverlayOpen(true);
          logActivity(
            callId,
            name,
            { url: safeUrl, label },
            "awaiting_confirmation",
            "Waiting for Browser access"
          );
          return {
            ok: false,
            status: "awaiting_access",
            missingAccess: "browser",
            instruction:
              "Ask the user briefly to tap Browser in the Give Access overlay so JARVIS can open links in a new tab.",
          };
        }

        const { openedInNewTab } = openSafeBrowserUrl(safeUrl, label);
        if (!openedInNewTab) {
          logActivity(
            callId,
            name,
            { url: safeUrl, label },
            "done",
            "Popup blocked; tap link shown"
          );
          return {
            ok: true,
            openedInNewTab: false,
            url: safeUrl,
            note: "Browser blocked the automatic tab. A tap-to-open link is now displayed on screen.",
          };
        }
        logActivity(callId, name, { url: safeUrl, label }, "done", "Opened");
        return { ok: true, openedInNewTab: true, url: safeUrl };
      }

      if (name === "connect_email") {
        console.log("[JARVIS Gmail Tool]", name, sanitizeForLog(args));
        if (hasGmailToken()) {
          grantAccessKind("email");
          logActivity(callId, name, args, "done", "Email already connected");
          return {
            ok: true,
            connected: true,
            message: "Your email is already connected in read-only mode, Sir.",
          };
        }

        setAccessErrorText(null);
        setAccessOverlayOpen(true);
        logActivity(
          callId,
          name,
          args,
          "awaiting_confirmation",
          "Prompted Email access button"
        );
        return {
          ok: false,
          status: "awaiting_access",
          missingAccess: "email",
          instruction:
            "Ask the user briefly to tap Email in the Give Access overlay on screen to sign in with Google (read-only).",
        };
      }

      if (
        name === "search_emails" ||
        name === "read_email" ||
        name === "summarize_email" ||
        name === "find_urgent" ||
        name === "find_attachments"
      ) {
        if (!accessGrantsRef.current.email || !hasGmailToken()) {
          pendingAccessToolRef.current = {
            callId,
            name,
            args,
            kind: "email",
          };
          pendingGmailToolRef.current = { callId, name, args };
          setAccessErrorText(null);
          setAccessOverlayOpen(true);
          logActivity(
            callId,
            name,
            args,
            "awaiting_confirmation",
            "Waiting for Email access"
          );
          return {
            ok: false,
            status: "awaiting_access",
            missingAccess: "email",
            instruction:
              "Ask the user briefly to tap Email in the Give Access overlay on screen to connect read-only Gmail.",
          };
        }
        return await executeGmailTool(callId, name, args);
      }

      if (name === "list_contacts") {
        const current = loadContacts();
        if (!accessGrantsRef.current.contacts && current.length === 0) {
          pendingAccessToolRef.current = {
            callId,
            name,
            args,
            kind: "contacts",
          };
          setAccessErrorText(null);
          setAccessOverlayOpen(true);
          logActivity(
            callId,
            name,
            args,
            "awaiting_confirmation",
            "Waiting for Contacts access"
          );
          return {
            ok: false,
            status: "awaiting_access",
            missingAccess: "contacts",
            instruction:
              "Ask the user briefly to tap Contacts in the Give Access overlay to choose contacts to share.",
          };
        }
        setContacts(current);
        logActivity(callId, name, args, "done", `${current.length} contacts`);
        return { contacts: current };
      }

      if (name === "find_contact") {
        const query = String(args.name || "");
        const current = loadContacts();
        if (!accessGrantsRef.current.contacts && current.length === 0) {
          pendingAccessToolRef.current = {
            callId,
            name,
            args,
            kind: "contacts",
          };
          setAccessErrorText(null);
          setAccessOverlayOpen(true);
          logActivity(
            callId,
            name,
            args,
            "awaiting_confirmation",
            "Waiting for Contacts access"
          );
          return {
            ok: false,
            status: "awaiting_access",
            missingAccess: "contacts",
            instruction:
              "Ask the user briefly to tap Contacts in the Give Access overlay to choose contacts to share.",
          };
        }
        const matches = findContactsByName(query);
        logActivity(callId, name, args, "done", `${matches.length} match(es)`);
        return { matches };
      }

      if (name === "add_contact") {
        const saved = upsertContact({
          name: String(args.name || ""),
          phone: String(args.phone || ""),
          email: args.email ? String(args.email) : undefined,
        });
        setContacts(loadContacts());
        logActivity(callId, name, args, "done", `Saved ${saved.name}`);
        return { ok: true, contact: saved };
      }

      if (name === "remove_contact") {
        const targetName = String(args.name || "");
        const actionId = `act_${Date.now()}`;
        const action: PendingAction = {
          id: actionId,
          callId,
          toolName: name,
          kind: "remove_contact",
          title: `Delete contact "${targetName}"?`,
          detail:
            "This removes the contact from your browser contact list. Confirm and tap Approve.",
          recipient: targetName,
          spokenConfirmed: false,
          requiresSpokenAndScreen: true,
          contactNameToRemove: targetName,
        };
        setPendingAction(action);
        logActivity(callId, name, args, "awaiting_confirmation");
        return {
          status: "awaiting_confirmation",
          actionId,
          instruction:
            "Ask the user to confirm deleting this contact and tap Approve on screen.",
        };
      }

      if (
        name === "call_contact" ||
        name === "text_contact" ||
        name === "whatsapp_contact" ||
        name === "prepare_phone_call" ||
        name === "prepare_sms" ||
        name === "prepare_whatsapp"
      ) {
        const rawName = String(args.name ?? args.contactName ?? "").trim();
        const rawPhone = String(args.phone || "").trim();
        const message = String(args.message || "").trim();

        let resolvedName = rawName;
        let resolvedPhone = rawPhone;

        if (!resolvedPhone && rawName) {
          const nameDigitsOnly = rawName.replace(/\D/g, "");
          if (nameDigitsOnly.length >= 7 && /^[\d+\-()\s.]+$/.test(rawName)) {
            resolvedPhone = rawName;
            resolvedName = "";
          } else {
            const matches = findContactsByName(rawName);
            if (matches.length === 0) {
              if (!accessGrantsRef.current.contacts) {
                pendingAccessToolRef.current = {
                  callId,
                  name,
                  args,
                  kind: "contacts",
                };
                setAccessErrorText(null);
                setAccessOverlayOpen(true);
                logActivity(
                  callId,
                  name,
                  { name: rawName },
                  "awaiting_confirmation",
                  "Waiting for Contacts access"
                );
                return {
                  ok: false,
                  status: "awaiting_access",
                  missingAccess: "contacts",
                  instruction:
                    "Ask the user briefly to tap Contacts in the Give Access overlay to pick their contacts.",
                };
              }

              logActivity(
                callId,
                name,
                { name: rawName },
                "error",
                "Contact not found"
              );
              return {
                ok: false,
                found: false,
                message: `No saved contact matching "${rawName}" was found. Offer to let them add or pick contacts via Give Access or give the phone number directly.`,
              };
            }

            if (matches.length > 1) {
              return {
                ok: false,
                ambiguous: true,
                matches: matches.map((m) => ({ name: m.name, phone: m.phone })),
                instruction:
                  "Multiple saved contacts match that name. Ask the user which one they want before preparing the action.",
              };
            }

            resolvedName = matches[0].name;
            resolvedPhone = matches[0].phone;
          }
        }

        const isCall = name === "call_contact" || name === "prepare_phone_call";
        const isSms = name === "text_contact" || name === "prepare_sms";
        const isWhatsApp =
          name === "whatsapp_contact" || name === "prepare_whatsapp";

        const digits = normalizePhoneDigits(resolvedPhone);
        const waDigits = normalizeWhatsAppDigits(resolvedPhone);
        if ((isWhatsApp && !waDigits) || (!isWhatsApp && !digits)) {
          return {
            error: isWhatsApp
              ? "A valid phone number with country code digits is required for WhatsApp."
              : "No valid phone number was found for this contact.",
          };
        }

        const actionId = `act_${Date.now()}`;
        const label = resolvedName
          ? `${resolvedName} (${resolvedPhone})`
          : resolvedPhone;

        const action: PendingAction = isCall
          ? {
              id: actionId,
              callId,
              toolName: name,
              kind: "call",
              title: "Open Phone Dialer",
              detail:
                "Web browsers cannot place calls directly. Tap Approve to open your phone dialer.",
              recipient: label,
              href: `tel:${digits}`,
              spokenConfirmed: false,
            }
          : isSms
          ? {
              id: actionId,
              callId,
              toolName: name,
              kind: "sms",
              title: "Open SMS Messages",
              detail:
                "This opens your device's Messages app with the text prefilled so you can press Send.",
              recipient: label,
              messagePreview: message,
              href: `sms:${digits}?body=${encodeURIComponent(message)}`,
              spokenConfirmed: false,
            }
          : {
              id: actionId,
              callId,
              toolName: name,
              kind: "whatsapp",
              title: "Open WhatsApp Chat",
              detail:
                "This opens WhatsApp with the message prefilled so you can confirm and press Send.",
              recipient: label,
              messagePreview: message,
              href: `https://wa.me/${waDigits}?text=${encodeURIComponent(
                message
              )}`,
              spokenConfirmed: false,
            };

        setPendingAction(action);
        logActivity(
          callId,
          name,
          { name: resolvedName, phone: resolvedPhone, message },
          "awaiting_confirmation"
        );
        return {
          status: "awaiting_confirmation",
          actionId,
          recipient: label,
          messagePreview: message || undefined,
          instruction: isCall
            ? `Tell the user you are ready to call ${label}, and ask them to tap Approve on screen to open the dialer.`
            : isSms
            ? `Show the recipient (${label}) and the SMS text, and ask the user to tap Approve on screen to open Messages.`
            : `Show the recipient (${label}) and the WhatsApp text, and ask the user to tap Approve on screen to open WhatsApp.`,
        };
      }

      if (name === "request_email_action") {
        console.log("[JARVIS Gmail Tool]", name, sanitizeForLog(args));
        const actionType = String(args.action || "send").toLowerCase();
        const to = args.to ? String(args.to) : "";
        const subject = args.subject ? String(args.subject) : "";
        const body = args.body ? String(args.body) : "";
        const actionId = `act_${Date.now()}`;

        const canMailto = actionType === "reply" && Boolean(to);
        const mailtoHref = canMailto
          ? `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
              subject
            )}&body=${encodeURIComponent(body)}`
          : undefined;

        const action: PendingAction = {
          id: actionId,
          callId,
          toolName: name,
          kind: "email_action",
          title: canMailto
            ? "Open Reply Draft in Mail App"
            : "Email Access Is Read-Only",
          detail: canMailto
            ? "Email access is read-only. Tap Approve to open this reply draft in your mail app so you can press Send yourself."
            : "Email access is read-only, so sending new emails, forwarding, deleting, or labeling emails is disabled.",
          recipient: to || undefined,
          messagePreview: body || subject || undefined,
          href: mailtoHref,
          spokenConfirmed: false,
          readOnlyBlocked: !canMailto,
        };
        setPendingAction(action);
        logActivity(callId, name, args, "awaiting_confirmation");
        return {
          status: canMailto ? "awaiting_confirmation" : "read_only_mode",
          actionId,
          draftBody: body || undefined,
          message: canMailto
            ? "Draft the reply text for the user and ask them to tap Approve on screen to open the prefilled mailto reply so they can press Send themselves."
            : "Email access is strictly read-only. Sending, forwarding, deleting, or labeling is not allowed. Tell the user clearly.",
        };
      }

      if (name === "resolve_pending_action") {
        const decision = String(args.decision || "").toLowerCase();
        const current = pendingActionRef.current;
        if (!current) {
          return { ok: false, message: "No pending action on screen." };
        }
        if (decision === "reject") {
          setPendingAction(null);
          logActivity(
            current.callId,
            current.toolName,
            { actionId: current.id },
            "rejected",
            "Rejected by voice"
          );
          return { ok: true, status: "rejected" };
        }
        setPendingAction((prev) =>
          prev ? { ...prev, spokenConfirmed: true } : null
        );
        return {
          ok: true,
          status: "spoken_confirmed",
          instruction:
            "Tell the user confirmation is noted and ask them to tap Approve on screen to launch it.",
        };
      }

      if (name === "request_vision_share") {
        const requestedSource =
          String(args.source || "screen").toLowerCase() === "camera"
            ? "camera"
            : "screen";

        if (visionModeRef.current === requestedSource) {
          logActivity(
            callId,
            name,
            args,
            "done",
            `Already active (${visionModeRef.current})`
          );
          return {
            ok: true,
            alreadyActive: true,
            mode: visionModeRef.current,
            message: `${requestedSource} sharing is already active.`,
          };
        }

        if (requestedSource === "screen") {
          const canDisplayShare =
            typeof navigator.mediaDevices?.getDisplayMedia === "function";
          if (!canDisplayShare) {
            logActivity(
              callId,
              name,
              args,
              "error",
              "Screen share unsupported in this browser"
            );
            return {
              ok: false,
              supported: false,
              instruction:
                'Tell the user: "Sir, this browser does not allow screen sharing. It works in Chrome or Edge on a computer." Then offer to use the camera instead.',
            };
          }

          setPendingShareSource("screen");
          logActivity(
            callId,
            name,
            args,
            "awaiting_confirmation",
            "Prompted user tap to share screen"
          );
          return {
            ok: true,
            status: "awaiting_user_tap",
            source: "screen",
            instruction:
              "Ask the user briefly to tap Share Screen on screen (or the screen-share button). Capture will only begin when they tap.",
          };
        }

        if (!accessGrantsRef.current.camera) {
          pendingAccessToolRef.current = {
            callId,
            name,
            args,
            kind: "camera",
          };
          setAccessErrorText(null);
          setAccessOverlayOpen(true);
          logActivity(
            callId,
            name,
            args,
            "awaiting_confirmation",
            "Waiting for Camera access"
          );
          return {
            ok: false,
            status: "awaiting_access",
            missingAccess: "camera",
            instruction:
              "Ask the user briefly to tap Camera in the Give Access overlay on screen first.",
          };
        }

        setPendingShareSource("camera");
        logActivity(
          callId,
          name,
          args,
          "awaiting_confirmation",
          "Prompted user tap to share camera"
        );
        return {
          ok: true,
          status: "awaiting_user_tap",
          source: "camera",
          instruction:
            "Ask the user briefly to tap Use Camera on screen (or the eye icon). Capture will only begin when they tap.",
        };
      }

      if (name === "stop_vision_share") {
        const wasActive = visionModeRef.current !== "off";
        stopVisionShare(false);
        logActivity(
          callId,
          name,
          args,
          "done",
          wasActive ? "Stopped sharing" : "Already stopped"
        );
        return {
          ok: true,
          stopped: true,
          wasActive,
        };
      }

      if (name === "highlight_at") {
        if (visionModeRef.current === "off") {
          logActivity(callId, name, args, "error", "Vision not active");
          return {
            error: "Screen or camera sharing is not active right now.",
          };
        }
        const x = Math.max(0, Math.min(1, Number(args.x) || 0.5));
        const y = Math.max(0, Math.min(1, Number(args.y) || 0.5));
        const label = String(args.label || "").slice(0, 60);

        if (highlightTimerRef.current !== null) {
          clearTimeout(highlightTimerRef.current);
        }
        setVisionHighlight({
          id: `hl_${Date.now()}`,
          x,
          y,
          label,
        });
        highlightTimerRef.current = window.setTimeout(() => {
          setVisionHighlight(null);
          highlightTimerRef.current = null;
        }, 5000);

        logActivity(callId, name, { x, y, label }, "done", "Highlighted for 5s");
        return { ok: true, x, y, label, durationSeconds: 5 };
      }

      if (name === "tap_element") {
        const description = String(args.description || "");
        const matched = findInAppInteractiveElement(description);
        if (!matched) {
          pendingTapElementRef.current = null;
          logActivity(
            callId,
            name,
            { description },
            "error",
            "No matching in-app element"
          );
          return {
            ok: false,
            inAppMatch: false,
            message:
              "No matching button or link was found inside this JARVIS web app. Remember: a web app cannot tap or control other apps or the phone screen outside this page. Tell the user honestly and offer to use highlight_at to point where to tap instead.",
          };
        }

        const actionId = `act_${Date.now()}`;
        pendingTapElementRef.current = matched.element;
        const action: PendingAction = {
          id: actionId,
          callId,
          toolName: name,
          kind: "tap_element",
          title: "Tap In-App Control",
          detail: "Confirm tapping this button inside JARVIS:",
          messagePreview: matched.label,
          spokenConfirmed: false,
        };
        setPendingAction(action);
        logActivity(
          callId,
          name,
          { description, matchedLabel: matched.label },
          "awaiting_confirmation"
        );
        return {
          status: "awaiting_confirmation",
          actionId,
          matchedLabel: matched.label,
          instruction:
            "Ask the user to confirm tapping this button inside JARVIS and tap Approve on screen.",
        };
      }

      if (name === "switch_camera") {
        const facing = String(args.facing || "flip");
        const result = await switchCamera(facing);
        if (result.ok) {
          logActivity(
            callId,
            name,
            { facing: result.activeCamera },
            "done",
            `${result.activeCamera} camera active`
          );
          return {
            ok: true,
            activeCamera: result.activeCamera,
            instruction: `Confirm briefly that the ${result.activeCamera} camera is now active, e.g. "${
              result.activeCamera === "front" ? "Front" : "Back"
            } camera active, Sir."`,
          };
        }
        logActivity(
          callId,
          name,
          { facing },
          result.status === "awaiting_user_tap" ? "awaiting_confirmation" : "error",
          result.message
        );
        return result;
      }

      if (name === "remember_memory") {
        const key = String(args.key || "");
        const fact = String(args.fact || "");
        const category = args.category ? String(args.category) : "general";
        const emotion = args.emotion ? String(args.emotion) : undefined;
        const saved = upsertMemory({ key, fact, category, emotion });
        const nextMemories = loadMemories();
        setMemories(nextMemories);
        memoriesRef.current = nextMemories;
        sendWsJson({
          type: "memory_context",
          memories: nextMemories,
          recentTopics: recentTopicsRef.current,
        });
        logActivity(
          callId,
          name,
          { key, fact, category },
          saved ? "done" : "error",
          saved ? `Saved memory: ${saved.key}` : "Could not save memory"
        );
        return saved
          ? { ok: true, memory: saved }
          : { ok: false, error: "Invalid or unsafe memory content." };
      }

      if (name === "recall_memories") {
        const query = args.query ? String(args.query) : "";
        const matches = searchMemories(query);
        logActivity(
          callId,
          name,
          { query },
          "done",
          `${matches.length} memory item(s)`
        );
        return {
          memories: matches,
          recentTopics: recentTopicsRef.current,
        };
      }

      if (name === "forget_memory") {
        const query = String(args.query || "");
        const removed = deleteMemory(query);
        const nextMemories = loadMemories();
        setMemories(nextMemories);
        memoriesRef.current = nextMemories;
        sendWsJson({
          type: "memory_context",
          memories: nextMemories,
          recentTopics: recentTopicsRef.current,
        });
        logActivity(
          callId,
          name,
          { query },
          removed ? "done" : "error",
          removed ? `Forgot: ${removed.key}` : "No matching memory found"
        );
        return removed
          ? { ok: true, removed }
          : { ok: false, message: `No saved memory matched "${query}".` };
      }

      if (name === "set_emotion") {
        const nextEmotion = normalizeEmotion(String(args.emotion || "calm"));
        setJarvisEmotion(nextEmotion);
        jarvisEmotionRef.current = nextEmotion;
        sendWsJson({ type: "emotion_state", emotion: nextEmotion });
        logActivity(callId, name, { emotion: nextEmotion }, "done", nextEmotion);
        return { ok: true, emotion: nextEmotion };
      }

      return { error: `Unknown tool: ${name}` };
    },
    [
      clearChat,
      executeGmailTool,
      grantAccessKind,
      logActivity,
      openSafeBrowserUrl,
      sendWsJson,
      stopVisionShare,
      switchCamera,
    ]
  );

  const handleToolRequest = useCallback(
    async (callId: string, name: string, args: Record<string, unknown>) => {
      const response = await executeTool(callId, name, args);
      sendWsJson({
        type: "tool_result",
        callId,
        name,
        response,
      });
    },
    [executeTool, sendWsJson]
  );

  const streamChatTurn = useCallback(
    async (initialContents: GeminiWireContent[], assistantMsgId: string) => {
      setChatStreaming(true);
      setChatError(null);
      if (!inCallRef.current) {
        setJarvisState("thinking");
      }

      let workingContents: GeminiWireContent[] = initialContents;
      let accumulatedText = "";

      try {
        for (let hop = 0; hop < 5; hop++) {
          const visionStateParam =
            visionModeRef.current === "off"
              ? "none"
              : visionModeRef.current === "screen"
              ? "screen"
              : cameraFacingRef.current === "front"
              ? "camera_front"
              : "camera_back";

          let hopSucceeded = false;
          let nextToolCalls: Array<{
            id: string;
            name: string;
            args: Record<string, unknown>;
          }> | null = null;
          let nextModelContent: GeminiWireContent | null = null;
          let lastAttemptError: string | null = null;

          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const res = await fetch("/api/chat/stream", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  contents: workingContents,
                  memories: memoriesRef.current,
                  recentTopics: recentTopicsRef.current,
                  visionState: visionStateParam,
                  emotion: jarvisEmotionRef.current,
                  browserAccessGranted: accessGrantsRef.current.browser,
                }),
              });

              if (!res.ok) {
                const errJson = (await res.json().catch(() => ({}))) as {
                  error?: string;
                };
                const errMsg =
                  errJson.error || `Request failed (${res.status})`;
                if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
                  await new Promise((r) => window.setTimeout(r, 900));
                  continue;
                }
                lastAttemptError = errMsg;
                break;
              }

              if (!res.body) {
                if (attempt === 0) {
                  await new Promise((r) => window.setTimeout(r, 900));
                  continue;
                }
                lastAttemptError = "Empty response stream.";
                break;
              }

              const reader = res.body.getReader();
              const decoder = new TextDecoder();
              let sseBuffer = "";
              let streamRetryableErr: string | null = null;
              let streamFatalErr: string | null = null;
              let hopText = "";

              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                sseBuffer += decoder.decode(value, { stream: true });

                const lines = sseBuffer.split("\n");
                sseBuffer = lines.pop() ?? "";

                for (const rawLine of lines) {
                  const line = rawLine.trim();
                  if (!line.startsWith("data:")) continue;
                  const payloadStr = line.slice(5).trim();
                  if (!payloadStr) continue;

                  let evt: {
                    type?: string;
                    text?: string;
                    callId?: string;
                    name?: string;
                    args?: Record<string, unknown>;
                    status?: ActivityEntry["status"];
                    summary?: string;
                    modelContent?: GeminiWireContent;
                    calls?: Array<{
                      id: string;
                      name: string;
                      args: Record<string, unknown>;
                    }>;
                    retryable?: boolean;
                    message?: string;
                  };
                  try {
                    evt = JSON.parse(payloadStr) as typeof evt;
                  } catch {
                    continue;
                  }

                  if (evt.type === "delta" && evt.text) {
                    hopText += evt.text;
                    const updatedTotal = accumulatedText + hopText;
                    setChatMessages((prev) =>
                      prev.map((m) =>
                        m.id === assistantMsgId ? { ...m, text: updatedTotal } : m
                      )
                    );
                    if (!inCallRef.current) {
                      setCaption(updatedTotal);
                    }
                  } else if (
                    evt.type === "tool_status" &&
                    evt.callId &&
                    evt.name
                  ) {
                    logActivity(
                      evt.callId,
                      evt.name,
                      evt.args || {},
                      evt.status || "done",
                      evt.summary
                    );
                  } else if (
                    evt.type === "tool_requests" &&
                    evt.modelContent &&
                    Array.isArray(evt.calls)
                  ) {
                    nextModelContent = evt.modelContent;
                    nextToolCalls = evt.calls;
                  } else if (evt.type === "error") {
                    if (evt.retryable && attempt === 0 && !hopText) {
                      streamRetryableErr =
                        evt.message || "Temporary API error.";
                    } else {
                      streamFatalErr =
                        evt.message || "Could not reach JARVIS right now.";
                    }
                  }
                }
              }

              if (streamRetryableErr) {
                await new Promise((r) => window.setTimeout(r, 900));
                continue;
              }
              if (streamFatalErr) {
                lastAttemptError = streamFatalErr;
                break;
              }

              accumulatedText += hopText;
              hopSucceeded = true;
              break;
            } catch (err) {
              if (attempt === 0) {
                await new Promise((r) => window.setTimeout(r, 900));
                continue;
              }
              lastAttemptError =
                err instanceof Error
                  ? err.message
                  : "Network error contacting JARVIS.";
            }
          }

          if (!hopSucceeded) {
            setChatError(
              lastAttemptError || "Could not reach JARVIS. Please try again."
            );
            if (!accumulatedText.trim()) {
              setChatMessages((prev) =>
                prev.filter((m) => m.id !== assistantMsgId)
              );
            }
            return;
          }

          if (nextToolCalls && nextToolCalls.length > 0 && nextModelContent) {
            const responseParts: GeminiWirePart[] = [];
            for (const call of nextToolCalls) {
              const toolResp = await executeTool(
                call.id,
                call.name,
                call.args || {}
              );
              responseParts.push({
                functionResponse: {
                  id: call.id,
                  name: call.name,
                  response: toolResp,
                },
              });
            }
            workingContents = [
              ...workingContents,
              nextModelContent,
              { role: "user", parts: responseParts },
            ];
            continue;
          }

          break;
        }

        const finalText = accumulatedText.trim();
        if (finalText) {
          const syncedHistory = chatMessagesRef.current
            .slice(-16)
            .filter((m) => m.text.trim().length > 0)
            .map((m) => ({ role: m.role, text: m.text }));
          sendWsJson({ type: "chat_history", messages: syncedHistory });

          if (speakerEnabledRef.current) {
            void speakTextWithGeminiTts(finalText);
          }
        }
      } finally {
        setChatStreaming(false);
        if (!inCallRef.current && !ttsSourceRef.current) {
          setJarvisState("idle");
        }
      }
    },
    [executeTool, logActivity, sendWsJson, speakTextWithGeminiTts]
  );

  const handleSendChatMessage = useCallback(
    (rawText: string, image?: ChatImageAttachment | null) => {
      const trimmed = rawText.trim();
      if (!trimmed && !image) return;
      if (chatStreaming) return;

      if (speakerEnabledRef.current) {
        unlockTtsAudioContext();
      }

      if (!image && /^\s*clear\s+(chat|history|messages)\s*$/i.test(trimmed)) {
        clearChat();
        if (speakerEnabledRef.current) {
          void speakTextWithGeminiTts("Chat cleared, Sir.");
        }
        return;
      }

      const priorHistory: GeminiWireContent[] = chatMessagesRef.current
        .slice(-24)
        .filter((m) => m.text.trim().length > 0)
        .map((m) => ({
          role: m.role === "assistant" ? ("model" as const) : ("user" as const),
          parts: [{ text: m.text }],
        }));

      const userParts: GeminiWirePart[] = [];
      userParts.push({
        text: trimmed || "Please inspect this image and help me with it, Sir.",
      });
      if (image) {
        userParts.push({
          inlineData: {
            mimeType: image.mimeType,
            data: image.base64,
          },
        });
      } else if (visionModeRef.current !== "off") {
        const liveFrame = captureCurrentVisionFrame();
        if (liveFrame) {
          userParts.push({
            inlineData: {
              mimeType: liveFrame.mimeType,
              data: liveFrame.base64,
            },
          });
        }
      }

      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `msg_u_${now}`,
        role: "user",
        text: trimmed || "Image",
        source: "chat",
        timestamp: now,
        imageDataUrl: image?.dataUrl,
      };
      const assistantMsgId = `msg_a_${now + 1}`;
      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: "assistant",
        text: "",
        source: "chat",
        timestamp: now + 1,
      };

      const nextMessages = [
        ...chatMessagesRef.current,
        userMsg,
        assistantPlaceholder,
      ];
      chatMessagesRef.current = nextMessages;
      setChatMessages(nextMessages);

      const contents: GeminiWireContent[] = [
        ...priorHistory,
        { role: "user", parts: userParts },
      ];

      void streamChatTurn(contents, assistantMsgId);
    },
    [
      captureCurrentVisionFrame,
      chatStreaming,
      clearChat,
      speakTextWithGeminiTts,
      streamChatTurn,
      unlockTtsAudioContext,
    ]
  );

  const handleToggleSpeaker = useCallback(() => {
    setSpeakerEnabled((prev) => {
      const next = !prev;
      speakerEnabledRef.current = next;
      saveSpeakerPreference(next);
      if (next) {
        unlockTtsAudioContext();
      } else {
        stopTtsPlayback();
      }
      return next;
    });
  }, [stopTtsPlayback, unlockTtsAudioContext]);

  const connectWebSocket = useCallback(() => {
    if (!inCallRef.current) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/live?sessionId=${encodeURIComponent(
      sessionIdRef.current
    )}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log("[JARVIS WS] connected");
      reconnectAttemptRef.current = 0;
      sendWsJson({ type: "access_grants", grants: accessGrantsRef.current });
      sendWsJson({
        type: "memory_context",
        memories: memoriesRef.current,
        recentTopics: recentTopicsRef.current,
      });
      sendWsJson({ type: "emotion_state", emotion: jarvisEmotionRef.current });
      const recentChat = chatMessagesRef.current
        .slice(-16)
        .filter((m) => m.text.trim().length > 0)
        .map((m) => ({ role: m.role, text: m.text }));
      if (recentChat.length > 0) {
        sendWsJson({ type: "chat_history", messages: recentChat });
      }
      if (visionModeRef.current !== "off") {
        syncVisionStateToServer(visionModeRef.current, cameraFacingRef.current);
      }
    };

    ws.onerror = () => {
      console.error("[JARVIS WS] WebSocket error");
      setErrorMsg("WebSocket connection error. Reconnecting...");
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          data?: string;
          mimeType?: string;
          text?: string;
          message?: string;
          callId?: string;
          name?: string;
          args?: Record<string, unknown>;
          status?: ActivityEntry["status"];
          summary?: string;
        };

        console.log("[JARVIS WS <-]", msg.type);

        if (msg.type === "ready") {
          setErrorMsg(null);
          syncStateToListeningOrSpeaking();
        } else if (msg.type === "audio" && msg.data) {
          setJarvisState("speaking");
          audioEngineRef.current?.enqueueOutputAudio(
            msg.data,
            () => {
              syncStateToListeningOrSpeaking();
            },
            (audioErr) => {
              console.error("[JARVIS Audio Error]", audioErr);
              setErrorMsg(audioErr);
            }
          );
        } else if (msg.type === "output_transcript" && msg.text) {
          const chunkText = msg.text;
          if (isNewTurnRef.current) {
            isNewTurnRef.current = false;
            setCaption(chunkText);
            sessionAssistantLastRef.current = chunkText;
          } else {
            setCaption((prev) => prev + chunkText);
            sessionAssistantLastRef.current += chunkText;
          }

          setChatMessages((prev) => {
            const currentId = voiceAssistantMsgIdRef.current;
            if (currentId) {
              return prev.map((m) =>
                m.id === currentId ? { ...m, text: m.text + chunkText } : m
              );
            }
            const newId = `voice_a_${Date.now()}_${Math.random()
              .toString(36)
              .slice(2, 6)}`;
            voiceAssistantMsgIdRef.current = newId;
            return [
              ...prev,
              {
                id: newId,
                role: "assistant",
                text: chunkText,
                source: "voice",
                timestamp: Date.now(),
              },
            ];
          });
        } else if (msg.type === "input_transcript") {
          if (msg.text) {
            const chunkText = msg.text;
            currentUserTurnTextRef.current += chunkText;
            setChatMessages((prev) => {
              const currentId = voiceUserMsgIdRef.current;
              if (currentId) {
                return prev.map((m) =>
                  m.id === currentId ? { ...m, text: m.text + chunkText } : m
                );
              }
              const newId = `voice_u_${Date.now()}_${Math.random()
                .toString(36)
                .slice(2, 6)}`;
              voiceUserMsgIdRef.current = newId;
              return [
                ...prev,
                {
                  id: newId,
                  role: "user",
                  text: chunkText,
                  source: "voice",
                  timestamp: Date.now(),
                },
              ];
            });
          }
          if (!audioEngineRef.current?.hasActiveOutput()) {
            setJarvisState("listening");
          }
        } else if (msg.type === "turn_complete") {
          const spokenByUser = currentUserTurnTextRef.current.trim();
          if (spokenByUser.length > 0) {
            sessionUserUtterancesRef.current = [
              ...sessionUserUtterancesRef.current,
              spokenByUser,
            ].slice(-6);
            currentUserTurnTextRef.current = "";
          }
          voiceUserMsgIdRef.current = null;
          voiceAssistantMsgIdRef.current = null;
          isNewTurnRef.current = true;
          syncStateToListeningOrSpeaking();
        } else if (msg.type === "interrupted") {
          voiceUserMsgIdRef.current = null;
          voiceAssistantMsgIdRef.current = null;
          isNewTurnRef.current = true;
          audioEngineRef.current?.interruptOutput();
          setJarvisState("listening");
        } else if (msg.type === "tool_activity" && msg.callId && msg.name) {
          if (msg.status === "running") {
            activeTurnToolsRef.current += 1;
            setJarvisState("thinking");
          } else {
            activeTurnToolsRef.current = Math.max(
              0,
              activeTurnToolsRef.current - 1
            );
            syncStateToListeningOrSpeaking();
          }
          logActivity(
            msg.callId,
            msg.name,
            msg.args || {},
            msg.status || "done",
            msg.summary
          );
        } else if (msg.type === "tool_request" && msg.callId && msg.name) {
          void handleToolRequest(msg.callId, msg.name, msg.args || {});
        } else if (msg.type === "error") {
          console.error("[JARVIS Server Error]", msg.message);
          setErrorMsg(msg.message || "Audio stream error.");
        } else if (msg.type === "fatal_error") {
          console.error("[JARVIS Fatal Error]", msg.message);
          setErrorMsg(msg.message || "Connection error.");
          inCallRef.current = false;
          setInCall(false);
          setJarvisState("idle");
          audioEngineRef.current?.stop();
          audioEngineRef.current = null;
          ws.close();
        }
      } catch (err) {
        console.error("[JARVIS WS] Parse error:", err);
      }
    };

    ws.onclose = (closeEvent) => {
      console.log("[JARVIS WS] closed", closeEvent.code, closeEvent.reason);
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      if (inCallRef.current) {
        // Auto-reconnect seamlessly while call is active
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current += 1;
        const delay = Math.min(4000, 350 * Math.pow(1.6, attempt));
        reconnectTimerRef.current = window.setTimeout(() => {
          connectWebSocket();
        }, delay);
      }
    };
  }, [
    handleToolRequest,
    logActivity,
    sendWsJson,
    syncStateToListeningOrSpeaking,
    syncVisionStateToServer,
  ]);

  const endCall = useCallback(() => {
    inCallRef.current = false;
    setInCall(false);
    setJarvisState("idle");
    activeTurnToolsRef.current = 0;
    voiceUserMsgIdRef.current = null;
    voiceAssistantMsgIdRef.current = null;

    const leftoverUser = currentUserTurnTextRef.current.trim();
    if (leftoverUser.length > 0) {
      sessionUserUtterancesRef.current = [
        ...sessionUserUtterancesRef.current,
        leftoverUser,
      ].slice(-6);
      currentUserTurnTextRef.current = "";
    }
    if (sessionUserUtterancesRef.current.length > 0) {
      const userBits = sessionUserUtterancesRef.current.slice(-2).join(" / ");
      const jarvisBit = sessionAssistantLastRef.current.trim();
      const summaryText = jarvisBit
        ? `User talked about: ${userBits.slice(0, 130)}. JARVIS replied: ${jarvisBit.slice(0, 100)}`
        : `User talked about: ${userBits.slice(0, 220)}`;
      const updatedTopics = saveConversationTopic(
        summaryText,
        jarvisEmotionRef.current
      );
      setRecentTopics(updatedTopics);
      recentTopicsRef.current = updatedTopics;
    }
    sessionUserUtterancesRef.current = [];
    sessionAssistantLastRef.current = "";
    setJarvisEmotion("calm");
    jarvisEmotionRef.current = "calm";

    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    if (audioEngineRef.current) {
      audioEngineRef.current.stop();
      audioEngineRef.current = null;
    }

    stopVisionShare(false);
    setPendingAction(null);
    setBlockedUrl(null);
    setNeedsGmailAuth(false);
    setAccessOverlayOpen(false);
    pendingAccessToolRef.current = null;
  }, [stopVisionShare]);

  const startCall = useCallback(async () => {
    stopTtsPlayback();
    setErrorMsg(null);
    setCaption("");
    setJarvisState("connecting");
    setJarvisEmotion("calm");
    jarvisEmotionRef.current = "calm";
    sessionUserUtterancesRef.current = [];
    sessionAssistantLastRef.current = "";
    currentUserTurnTextRef.current = "";
    voiceUserMsgIdRef.current = null;
    voiceAssistantMsgIdRef.current = null;
    inCallRef.current = true;
    setInCall(true);
    sessionIdRef.current = `jarvis_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    isNewTurnRef.current = true;

    const engine = new VoiceAudioEngine();
    audioEngineRef.current = engine;
    // Create & resume single AudioContext synchronously inside user tap gesture
    try {
      engine.initAudioContextSync();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not initialize audio."
      );
    }

    try {
      await engine.startMic(
        (base64Pcm16) => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({ type: "audio", data: base64Pcm16 })
            );
          }
        },
        (rms) => {
          inputLevelRef.current = rms;
        }
      );
      grantAccessKind("microphone");
    } catch (err) {
      inCallRef.current = false;
      setInCall(false);
      setJarvisState("idle");
      engine.stop();
      audioEngineRef.current = null;

      const domErr = err as { name?: string; message?: string };
      if (
        domErr?.name === "NotAllowedError" ||
        domErr?.name === "PermissionDeniedError"
      ) {
        setErrorMsg(
          "Microphone permission denied. Please enable microphone access and tap Call again."
        );
      } else if (domErr?.name === "NotFoundError") {
        setErrorMsg("No microphone was found on this device.");
      } else {
        setErrorMsg(domErr?.message || "Could not access microphone.");
      }
      return;
    }

    connectWebSocket();
  }, [connectWebSocket, grantAccessKind, stopTtsPlayback]);

  useEffect(() => {
    return () => {
      endCall();
      stopTtsPlayback();
    };
  }, [endCall, stopTtsPlayback]);

  const handleToggleCall = () => {
    if (inCall) {
      endCall();
    } else {
      void startCall();
    }
  };

  const appendAssistantChatMessage = useCallback(
    (text: string) => {
      const msg: ChatMessage = {
        id: `chat_sys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: "assistant",
        text,
        source: "chat",
        timestamp: Date.now(),
      };
      const next = [...chatMessagesRef.current, msg];
      chatMessagesRef.current = next;
      setChatMessages(next);
      if (speakerEnabledRef.current) {
        void speakTextWithGeminiTts(text);
      }
    },
    [speakTextWithGeminiTts]
  );

  const resumeChatAfterAccess = useCallback(
    (systemContextText: string) => {
      const priorHistory: GeminiWireContent[] = chatMessagesRef.current
        .slice(-20)
        .filter((m) => m.text.trim().length > 0)
        .map((m) => ({
          role: m.role === "assistant" ? ("model" as const) : ("user" as const),
          parts: [{ text: m.text }],
        }));
      const assistantMsgId = `msg_a_${Date.now()}`;
      const placeholder: ChatMessage = {
        id: assistantMsgId,
        role: "assistant",
        text: "",
        source: "chat",
        timestamp: Date.now(),
      };
      const next = [...chatMessagesRef.current, placeholder];
      chatMessagesRef.current = next;
      setChatMessages(next);
      void streamChatTurn(
        [...priorHistory, { role: "user", parts: [{ text: systemContextText }] }],
        assistantMsgId
      );
    },
    [streamChatTurn]
  );

  const handleApprovePendingAction = (action: PendingAction) => {
    if (action.kind === "remove_contact" && action.contactNameToRemove) {
      if (inCallRef.current && !action.spokenConfirmed) {
        sendWsJson({
          type: "client_event",
          text: `[User tapped Approve on screen to delete contact "${action.contactNameToRemove}". Please ask them to confirm aloud or confirm if already requested.]`,
        });
        return;
      }
      deleteContactByName(action.contactNameToRemove);
      setContacts(loadContacts());
    }

    if (action.kind === "tap_element") {
      const target = pendingTapElementRef.current;
      pendingTapElementRef.current = null;
      logActivity(
        action.callId,
        action.toolName,
        { actionId: action.id },
        "done",
        "Tapped in-app control"
      );
      setPendingAction(null);
      if (target) {
        target.click();
      }
      if (inCallRef.current) {
        sendWsJson({
          type: "client_event",
          text: `[User tapped Approve on screen for ${action.title}. Action executed.]`,
        });
      } else if (chatOpenRef.current) {
        appendAssistantChatMessage(`Done, Sir. ${action.title} activated.`);
      }
      return;
    }

    logActivity(
      action.callId,
      action.toolName,
      { actionId: action.id },
      "done",
      "Approved on screen"
    );
    setPendingAction(null);
    if (inCallRef.current) {
      sendWsJson({
        type: "client_event",
        text: `[User tapped Approve on screen for ${action.title}.]`,
      });
    } else if (chatOpenRef.current) {
      appendAssistantChatMessage(`Proceeding with ${action.title}, Sir.`);
    }
  };

  const handleRejectPendingAction = (action: PendingAction) => {
    if (action.kind === "tap_element") {
      pendingTapElementRef.current = null;
    }
    logActivity(
      action.callId,
      action.toolName,
      { actionId: action.id },
      "rejected",
      "Rejected on screen"
    );
    setPendingAction(null);
    if (inCallRef.current) {
      sendWsJson({
        type: "client_event",
        text: `[User tapped Reject on screen for ${action.title}. Acknowledge briefly and drop it.]`,
      });
    } else if (chatOpenRef.current) {
      appendAssistantChatMessage(`Understood, Sir. Cancelled ${action.title}.`);
    }
  };

  const handleSignInGoogle = async () => {
    setIsSigningInGoogle(true);
    setGmailAuthError(null);
    setErrorMsg(null);
    try {
      const res = await signInWithGoogleForGmail(true);
      setGmailUserEmail(res.email ?? null);
      setGmailConnected(res.hasToken);
      setNeedsGmailAuth(false);
      grantAccessKind("email");
      const pending = pendingGmailToolRef.current;
      pendingGmailToolRef.current = null;
      if (pending) {
        try {
          console.log(
            "[JARVIS Gmail Tool]",
            pending.name,
            sanitizeForLog(pending.args)
          );
          const result = await runGmailOperation(pending.name, pending.args);
          logActivity(
            pending.callId,
            pending.name,
            pending.args,
            "done",
            "Gmail read completed after sign-in"
          );
          if (inCallRef.current) {
            sendWsJson({
              type: "client_event",
              text: `[Email access is now connected. Confirm briefly that Email is connected, and answer the user's earlier ${pending.name} request using this data: ${JSON.stringify(
                result
              )}]`,
            });
          } else if (chatOpenRef.current) {
            resumeChatAfterAccess(
              `[Email access is now connected. Confirm briefly that Email is connected, and answer my earlier ${pending.name} request concisely using this data: ${JSON.stringify(
                result
              )}]`
            );
          }
        } catch (opErr) {
          const msg =
            opErr instanceof Error ? opErr.message : "Gmail request failed.";
          setErrorMsg(msg);
          if (inCallRef.current) {
            sendWsJson({
              type: "client_event",
              text: `[Gmail error after sign-in: ${msg}. Explain briefly in one short sentence and offer to reconnect.]`,
            });
          } else if (chatOpenRef.current) {
            appendAssistantChatMessage(msg);
          }
        }
      } else if (inCallRef.current) {
        sendWsJson({
          type: "client_event",
          text: "[Email access is now connected in read-only mode. Tell the user briefly aloud what is now connected.]",
        });
      } else if (chatOpenRef.current) {
        appendAssistantChatMessage("Email access is now connected in read-only mode, Sir.");
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Google sign-in failed.";
      setGmailAuthError(msg);
      setErrorMsg(msg);
      if (inCallRef.current) {
        sendWsJson({
          type: "client_event",
          text: `[Google sign-in error: ${msg}. State what happened in one short sentence and offer to reconnect.]`,
        });
      }
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const handleCancelGmailAuth = () => {
    setNeedsGmailAuth(false);
    pendingGmailToolRef.current = null;
  };

  const handleSelectAccess = async (kind: AccessKind) => {
    setAccessBusyKind(kind);
    setAccessErrorText(null);
    setErrorMsg(null);
    const pending = pendingAccessToolRef.current;

    try {
      if (kind === "email") {
        await handleSignInGoogle();
        if (hasGmailToken()) {
          pendingAccessToolRef.current = null;
          setAccessOverlayOpen(false);
          if (!inCallRef.current) {
            setCaption("Email access is now connected, Sir.");
          }
        } else {
          setAccessErrorText("Google sign-in did not complete.");
        }
        return;
      }

      if (kind === "contacts") {
        const res = await pickContactsFromDevice();
        if (!res.supported) {
          const msg =
            "Contact Picker is not supported on this browser. Try Chrome on Android or add contacts in the hidden drawer.";
          setAccessErrorText(msg);
          if (inCallRef.current) {
            sendWsJson({
              type: "client_event",
              text: `[Contact Picker API is not supported in this browser. Tell the user honestly in one short sentence.]`,
            });
          }
          return;
        }

        const updatedContacts = loadContacts();
        setContacts(updatedContacts);
        if (res.chosen.length === 0 && updatedContacts.length === 0) {
          setAccessErrorText(
            "No contacts were selected. Tap Contacts again to choose contacts."
          );
          return;
        }

        grantAccessKind("contacts");
        pendingAccessToolRef.current = null;
        setAccessOverlayOpen(false);
        logActivity(
          `access_contacts_${Date.now()}`,
          "give_access",
          { kind: "contacts", count: res.chosen.length },
          "done",
          `Picked ${res.chosen.length} contact(s)`
        );

        if (inCallRef.current) {
          if (pending && pending.kind === "contacts") {
            sendWsJson({
              type: "client_event",
              text: `[Contacts access is now connected (${res.chosen.length} contact(s) shared). Say briefly that Contacts is now connected, then proceed with the user's earlier request (${pending.name} with args ${JSON.stringify(
                pending.args
              )}).]`,
            });
          } else {
            sendWsJson({
              type: "client_event",
              text: `[Contacts access is now connected (${res.chosen.length} contact(s) saved). Tell the user briefly aloud that Contacts is now connected.]`,
            });
          }
        } else if (chatOpenRef.current) {
          if (pending && pending.kind === "contacts") {
            resumeChatAfterAccess(
              `[Contacts access is now connected (${res.chosen.length} contact(s) shared). Confirm briefly and proceed with my earlier request (${pending.name} with args ${JSON.stringify(
                pending.args
              )}).]`
            );
          } else {
            appendAssistantChatMessage("Contacts access is now connected, Sir.");
          }
        } else {
          setCaption("Contacts access is now connected, Sir.");
        }
        return;
      }

      if (kind === "browser") {
        grantAccessKind("browser");
        pendingAccessToolRef.current = null;
        setAccessOverlayOpen(false);
        logActivity(
          `access_browser_${Date.now()}`,
          "give_access",
          { kind: "browser" },
          "done",
          "Browser access granted"
        );

        if (pending && pending.kind === "browser") {
          if (pending.name === "web_search") {
            const q = String(pending.args.query || "");
            if (inCallRef.current) {
              sendWsJson({
                type: "client_event",
                text: `[Browser access is now connected. Tell the user briefly that Browser is now connected, then call web_search for "${q}".]`,
              });
            } else if (chatOpenRef.current) {
              resumeChatAfterAccess(
                `[Browser access is now connected. Tell me briefly that Browser is connected, then call web_search for "${q}".]`
              );
            }
          } else if (
            pending.name === "open_url" ||
            pending.name === "search_site"
          ) {
            const url = String(pending.args.url || "");
            const label = String(pending.args.label || url);
            const { openedInNewTab } = openSafeBrowserUrl(url, label);
            if (inCallRef.current) {
              sendWsJson({
                type: "client_event",
                text: openedInNewTab
                  ? `[Browser access is now connected and ${label} was opened in a new tab. Confirm briefly aloud.]`
                  : `[Browser access is now connected. A tap-to-open link for ${label} is now on screen. Confirm briefly aloud.]`,
              });
            } else if (chatOpenRef.current) {
              appendAssistantChatMessage(
                openedInNewTab
                  ? `Browser connected. Opened [${label}](${url}), Sir.`
                  : `Browser connected. Tap [here](${url}) if the tab was blocked, Sir.`
              );
            }
          }
        } else if (inCallRef.current) {
          sendWsJson({
            type: "client_event",
            text: "[Browser access is now connected. Tell the user briefly aloud that Browser access is now connected.]",
          });
        } else if (chatOpenRef.current) {
          appendAssistantChatMessage("Browser access is now connected, Sir.");
        } else {
          setCaption("Browser access is now connected, Sir.");
        }
        return;
      }

      if (kind === "microphone") {
        if (!navigator.mediaDevices?.getUserMedia) {
          setAccessErrorText("Microphone is not supported in this browser.");
          return;
        }
        if (!inCallRef.current) {
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
          });
          for (const track of micStream.getTracks()) {
            track.stop();
          }
        }
        grantAccessKind("microphone");
        pendingAccessToolRef.current = null;
        setAccessOverlayOpen(false);
        logActivity(
          `access_mic_${Date.now()}`,
          "give_access",
          { kind: "microphone" },
          "done",
          "Microphone access granted"
        );
        if (inCallRef.current) {
          sendWsJson({
            type: "client_event",
            text: "[Microphone access is now connected. Tell the user briefly aloud that Microphone is now connected.]",
          });
        } else if (chatOpenRef.current) {
          appendAssistantChatMessage("Microphone access is now connected, Sir.");
        } else {
          setCaption("Microphone access is now connected, Sir.");
        }
        return;
      }

      if (kind === "camera") {
        const camStream = await acquireCameraStream("back");
        if (!camStream) {
          setAccessErrorText(
            "Camera permission was denied or no camera is available."
          );
          return;
        }
        for (const track of camStream.getTracks()) {
          track.stop();
        }
        grantAccessKind("camera");
        setAccessOverlayOpen(false);
        logActivity(
          `access_camera_${Date.now()}`,
          "give_access",
          { kind: "camera" },
          "done",
          "Camera access granted"
        );
        if (pending && pending.name === "request_vision_share") {
          pendingAccessToolRef.current = null;
          setPendingShareSource("camera");
          if (inCallRef.current) {
            sendWsJson({
              type: "client_event",
              text: "[Camera access is now connected. Tell the user briefly that Camera is now connected and tap Use Camera or the eye icon when ready.]",
            });
          } else if (chatOpenRef.current) {
            appendAssistantChatMessage(
              "Camera access is now connected, Sir. Tap Use Camera or the eye icon when ready."
            );
          }
        } else if (inCallRef.current) {
          sendWsJson({
            type: "client_event",
            text: "[Camera access is now connected. Tell the user briefly aloud that Camera is now connected.]",
          });
        } else if (chatOpenRef.current) {
          appendAssistantChatMessage("Camera access is now connected, Sir.");
        } else {
          setCaption("Camera access is now connected, Sir.");
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `Could not grant ${kind} access.`;
      setAccessErrorText(msg);
      if (inCallRef.current) {
        sendWsJson({
          type: "client_event",
          text: `[${kind} access failed: ${msg}. Explain briefly in one short sentence.]`,
        });
      }
    } finally {
      setAccessBusyKind(null);
    }
  };

  const getOutputLevel = useCallback(() => {
    return audioEngineRef.current?.getOutputAmplitude() ?? 0;
  }, []);

  const getInputLevel = useCallback(() => {
    return inputLevelRef.current;
  }, []);

  return (
    <main
      style={viewportHeight ? { height: `${viewportHeight}px` } : undefined}
      className="relative h-dvh w-screen touch-none overflow-hidden bg-black select-none"
    >
      {/* Invisible triple-tap zone at top center to open hidden tool activity & contacts drawer */}
      <button
        type="button"
        onClick={handleSecretTopTap}
        aria-hidden="true"
        tabIndex={-1}
        className="fixed top-0 left-1/2 z-30 h-12 w-36 -translate-x-1/2 bg-transparent focus:outline-none"
      />

      <HoloSphere
        state={jarvisState}
        emotion={jarvisEmotion}
        chatOpen={chatOpen}
        getOutputLevel={getOutputLevel}
        getInputLevel={getInputLevel}
      />

      <VisionOverlay
        visionMode={visionMode}
        cameraFacing={cameraFacing}
        videoRef={visionVideoRef}
        highlight={visionHighlight}
        pendingShareSource={pendingShareSource}
        onConfirmStartShare={(source) => {
          if (source === "screen") {
            void startScreenShare();
          } else {
            void startCameraShare();
          }
        }}
        onDismissSharePrompt={() => setPendingShareSource(null)}
      />

      <AccessOverlay
        open={accessOverlayOpen}
        grants={accessGrants}
        busyKind={accessBusyKind}
        errorText={accessErrorText}
        onSelectAccess={(kind) => void handleSelectAccess(kind)}
        onClose={() => {
          setAccessOverlayOpen(false);
          setAccessErrorText(null);
          pendingAccessToolRef.current = null;
        }}
      />

      <ApprovalModal
        pendingAction={pendingAction}
        onApproveAction={handleApprovePendingAction}
        onRejectAction={handleRejectPendingAction}
        needsGmailAuth={needsGmailAuth}
        isSigningIn={isSigningInGoogle}
        gmailAuthError={gmailAuthError}
        onSignInGoogle={() => void handleSignInGoogle()}
        onCancelGmailAuth={handleCancelGmailAuth}
        blockedUrl={blockedUrl}
        onDismissBlockedUrl={() => setBlockedUrl(null)}
      />

      {/* Bottom Caption + 5-Button Dock (hidden while ChatPanel is open, since ChatPanel shows compact mode controls) */}
      {!chatOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex flex-col items-center px-4 pb-safe-call">
          {errorMsg && (
            <p
              role="alert"
              className="pointer-events-auto mb-5 max-w-sm text-center text-xs leading-relaxed text-red-400 [@media(max-height:520px)]:mb-2"
            >
              {errorMsg}
            </p>
          )}

          <p
            aria-live="polite"
            className={`mb-6 max-w-md text-center text-sm leading-relaxed text-white/85 line-clamp-3 transition-opacity duration-300 [@media(max-height:520px)]:mb-2 [@media(max-height:520px)]:text-xs [@media(max-height:520px)]:leading-snug [@media(max-height:520px)]:line-clamp-2 ${
              caption && !errorMsg ? "opacity-100" : "opacity-0"
            }`}
          >
            {caption}
          </p>

          <div className="relative flex w-full items-center justify-center">
            <button
              type="button"
              onClick={() => void handleSignInGoogle()}
              disabled={isSigningInGoogle}
              aria-label={
                gmailConnected
                  ? "Reconnect Gmail (read-only)"
                  : "Connect email (Gmail read-only)"
              }
              className={`pointer-events-auto absolute right-[calc(50%+6.25rem)] sm:right-[calc(50%+6.75rem)] flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white disabled:opacity-50 ${
                gmailConnected
                  ? "bg-white text-black hover:bg-white/90"
                  : "bg-white/10 text-white/80 hover:bg-white/15"
              }`}
            >
              <Mail className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setChatError(null);
                setChatOpen(true);
              }}
              aria-label="Open text chat"
              className="pointer-events-auto absolute right-[calc(50%+3rem)] sm:right-[calc(50%+3.25rem)] flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-white/10 text-white/80 transition duration-150 hover:bg-white/15 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              <MessageSquare className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={handleToggleCall}
              aria-label={inCall ? "Hang up call" : "Start call with JARVIS"}
              className={`pointer-events-auto flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full transition-transform duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white [@media(max-height:520px)]:h-14 [@media(max-height:520px)]:w-14 ${
                inCall
                  ? "bg-red-600 text-white hover:bg-red-500"
                  : "bg-white/10 text-emerald-400 hover:bg-white/15"
              }`}
            >
              {inCall ? (
                <PhoneOff className="h-6 w-6 sm:h-7 sm:w-7" />
              ) : (
                <Phone className="h-6 w-6 sm:h-7 sm:w-7" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (visionMode === "camera") {
                  stopVisionShare(true);
                } else {
                  void startCameraShare();
                }
              }}
              aria-label={
                visionMode === "camera"
                  ? "Stop sharing camera"
                  : "Share camera"
              }
              className={`pointer-events-auto absolute left-[calc(50%+3rem)] sm:left-[calc(50%+3.25rem)] flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white ${
                visionMode === "camera"
                  ? "bg-white text-black hover:bg-white/90"
                  : "bg-white/10 text-white/80 hover:bg-white/15"
              }`}
            >
              {visionMode === "camera" ? (
                <EyeOff className="h-5 w-5" />
              ) : (
                <Eye className="h-5 w-5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (visionMode === "screen") {
                  stopVisionShare(true);
                } else {
                  void startScreenShare();
                }
              }}
              aria-label={
                visionMode === "screen" ? "Stop sharing screen" : "Share screen"
              }
              className={`pointer-events-auto absolute left-[calc(50%+6.25rem)] sm:left-[calc(50%+6.75rem)] flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white ${
                visionMode === "screen"
                  ? "bg-white text-black hover:bg-white/90"
                  : "bg-white/10 text-white/80 hover:bg-white/15"
              }`}
            >
              {visionMode === "screen" ? (
                <MonitorOff className="h-5 w-5" />
              ) : (
                <MonitorUp className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>
      )}

      <ChatPanel
        open={chatOpen}
        viewportHeight={viewportHeight}
        messages={chatMessages}
        isStreaming={chatStreaming}
        errorText={chatError}
        speakerEnabled={speakerEnabled}
        onToggleSpeaker={handleToggleSpeaker}
        onSendMessage={handleSendChatMessage}
        onCloseChat={() => setChatOpen(false)}
        inCall={inCall}
        onToggleCall={handleToggleCall}
        visionMode={visionMode}
        onToggleCamera={() => {
          if (visionMode === "camera") {
            stopVisionShare(true);
          } else {
            void startCameraShare();
          }
        }}
        onToggleScreen={() => {
          if (visionMode === "screen") {
            stopVisionShare(true);
          } else {
            void startScreenShare();
          }
        }}
        gmailConnected={gmailConnected}
        onConnectGmail={() => void handleSignInGoogle()}
      />

      <HiddenActivityDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        activities={activities}
        contacts={contacts}
        onAddContact={(input) => {
          upsertContact(input);
          setContacts(loadContacts());
        }}
        onDeleteContact={(name) => {
          deleteContactByName(name);
          setContacts(loadContacts());
        }}
        memories={memories}
        onAddMemory={(input) => {
          upsertMemory(input);
          const next = loadMemories();
          setMemories(next);
          memoriesRef.current = next;
          sendWsJson({
            type: "memory_context",
            memories: next,
            recentTopics: recentTopicsRef.current,
          });
        }}
        onDeleteMemory={(id) => {
          deleteMemory(id);
          const next = loadMemories();
          setMemories(next);
          memoriesRef.current = next;
          sendWsJson({
            type: "memory_context",
            memories: next,
            recentTopics: recentTopicsRef.current,
          });
        }}
        gmailUserEmail={gmailUserEmail}
        onSignOutGmail={() => {
          void signOutGmail().then(() => setGmailUserEmail(null));
        }}
      />
    </main>
  );
}
