export type JarvisState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking";

export interface Contact {
  id: string;
  name: string;
  phone: string;
  email?: string;
}

export type PendingActionKind =
  | "call"
  | "sms"
  | "whatsapp"
  | "email_action"
  | "remove_contact"
  | "tap_element";

export type VisionMode = "off" | "screen" | "camera";

export type CameraFacing = "front" | "back";

export interface VisionHighlight {
  id: string;
  x: number;
  y: number;
  label: string;
}

export interface PendingAction {
  id: string;
  callId: string;
  toolName: string;
  kind: PendingActionKind;
  title: string;
  detail: string;
  recipient?: string;
  messagePreview?: string;
  href?: string;
  spokenConfirmed: boolean;
  requiresSpokenAndScreen?: boolean;
  readOnlyBlocked?: boolean;
  contactNameToRemove?: string;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  toolName: string;
  argsSummary: string;
  status: "running" | "done" | "rejected" | "error" | "awaiting_confirmation";
  outcome?: string;
}

export type JarvisEmotion =
  | "calm"
  | "warm"
  | "happy"
  | "excited"
  | "empathetic"
  | "focused"
  | "playful"
  | "concerned";

export type MemoryCategory =
  | "personal"
  | "preference"
  | "goal"
  | "relationship"
  | "context"
  | "general";

export interface MemoryEntry {
  id: string;
  key: string;
  fact: string;
  category: MemoryCategory;
  emotion?: JarvisEmotion;
  updatedAt: number;
}

export interface RecentConversationSummary {
  id: string;
  timestamp: string;
  summary: string;
  emotion?: JarvisEmotion;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  source: "chat" | "voice";
  timestamp: number;
  imageDataUrl?: string;
}

export interface BlockedUrlPrompt {
  url: string;
  label: string;
}
