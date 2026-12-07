import type { ChatMessage } from "../types/jarvis";

const CHAT_HISTORY_KEY = "jarvis_chat_history_v1";
const SPEAKER_PREF_KEY = "jarvis_chat_speaker_v1";

export function loadChatHistory(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(CHAT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m.id === "string" &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.text === "string" &&
          (m.source === "chat" || m.source === "voice") &&
          typeof m.timestamp === "number"
      )
      .slice(-80);
  } catch {
    return [];
  }
}

export function saveChatHistory(messages: ChatMessage[]): void {
  const trimmed = messages.slice(-80);
  try {
    localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Fallback if attached image data exceeds localStorage quota: strip inline images from older entries
    try {
      const textOnly = trimmed.map((m, idx) =>
        idx < trimmed.length - 4 && m.imageDataUrl
          ? { ...m, imageDataUrl: undefined }
          : m
      );
      localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(textOnly));
    } catch {
      try {
        const noImages = trimmed.map((m) => ({ ...m, imageDataUrl: undefined }));
        localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(noImages));
      } catch {
        // Ignore storage errors
      }
    }
  }
}

export function clearChatHistoryStorage(): void {
  try {
    localStorage.removeItem(CHAT_HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadSpeakerPreference(): boolean {
  try {
    return localStorage.getItem(SPEAKER_PREF_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveSpeakerPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SPEAKER_PREF_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export async function fileToCompressedDataUrl(
  file: Blob,
  maxWidth = 1024
): Promise<{ dataUrl: string; mimeType: string; base64: string }> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not read image."));
      image.src = bitmapUrl;
    });

    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not initialize image canvas.");
    }
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const commaIdx = dataUrl.indexOf(",");
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    return { dataUrl, mimeType: "image/jpeg", base64 };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
