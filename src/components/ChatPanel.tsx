import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Eye,
  EyeOff,
  ImagePlus,
  Mail,
  MessageSquare,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { fileToCompressedDataUrl } from "../lib/chatStorage";
import type { ChatMessage, VisionMode } from "../types/jarvis";
import { ChatMessageContent } from "./ChatMessageContent";

export interface ChatImageAttachment {
  dataUrl: string;
  mimeType: string;
  base64: string;
}

interface ChatPanelProps {
  open: boolean;
  viewportHeight: number | null;
  messages: ChatMessage[];
  isStreaming: boolean;
  errorText: string | null;
  speakerEnabled: boolean;
  onToggleSpeaker: () => void;
  onSendMessage: (text: string, image?: ChatImageAttachment | null) => void;
  onCloseChat: () => void;
  inCall: boolean;
  onToggleCall: () => void;
  visionMode: VisionMode;
  onToggleCamera: () => void;
  onToggleScreen: () => void;
  gmailConnected: boolean;
  onConnectGmail: () => void;
}

export function ChatPanel({
  open,
  viewportHeight,
  messages,
  isStreaming,
  errorText,
  speakerEnabled,
  onToggleSpeaker,
  onSendMessage,
  onCloseChat,
  inCall,
  onToggleCall,
  visionMode,
  onToggleCamera,
  onToggleScreen,
  gmailConnected,
  onConnectGmail,
}: ChatPanelProps) {
  const [inputText, setInputText] = useState("");
  const [attachedImage, setAttachedImage] =
    useState<ChatImageAttachment | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [open, messages]);

  const handleFile = async (blob: Blob) => {
    setAttachError(null);
    try {
      const compressed = await fileToCompressedDataUrl(blob, 1024);
      setAttachedImage(compressed);
    } catch {
      setAttachError("Could not load that image.");
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleFile(file);
          return;
        }
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed && !attachedImage) return;
    if (isStreaming) return;

    const imgToSend = attachedImage;
    setInputText("");
    setAttachedImage(null);
    setAttachError(null);
    onSendMessage(trimmed, imgToSend);
  };

  // Keep panel ~60% of visible viewport height, always leaving room for shrunk sphere above even with keyboard open
  const panelStyle =
    viewportHeight && viewportHeight > 0
      ? {
          height: `${Math.round(
            Math.min(viewportHeight * 0.6, Math.max(150, viewportHeight - 88))
          )}px`,
        }
      : undefined;

  return (
    <section
      aria-label="JARVIS text chat"
      aria-hidden={!open}
      style={panelStyle}
      className={`fixed inset-x-0 bottom-0 z-30 flex h-[60dvh] max-h-[calc(100dvh-5.5rem)] flex-col bg-black transition-transform duration-300 ease-out ${
        open
          ? "translate-y-0 pointer-events-auto"
          : "translate-y-full pointer-events-none"
      }`}
    >
      {/* Top bar: speaker toggle + compact mode controls (pure black, zero borders/lines) */}
      <div className="flex shrink-0 items-center justify-between px-4 pt-2 pb-1.5">
        <button
          type="button"
          onClick={onToggleSpeaker}
          aria-label={
            speakerEnabled ? "Mute JARVIS spoken chat replies" : "Speak chat replies aloud"
          }
          className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 ${
            speakerEnabled
              ? "bg-white text-black"
              : "bg-white/10 text-white/75 hover:bg-white/15"
          }`}
        >
          {speakerEnabled ? (
            <Volume2 className="h-4 w-4" />
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onConnectGmail}
            aria-label="Connect email"
            className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 ${
              gmailConnected
                ? "bg-white text-black"
                : "bg-white/10 text-white/80 hover:bg-white/15"
            }`}
          >
            <Mail className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onCloseChat}
            aria-label="Close text chat"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black transition active:scale-95"
          >
            <MessageSquare className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleCall}
            aria-label={inCall ? "Hang up call" : "Start call with JARVIS"}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 ${
              inCall
                ? "bg-red-600 text-white hover:bg-red-500"
                : "bg-white/10 text-emerald-400 hover:bg-white/15"
            }`}
          >
            {inCall ? (
              <PhoneOff className="h-4 w-4" />
            ) : (
              <Phone className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleCamera}
            aria-label={
              visionMode === "camera" ? "Stop sharing camera" : "Share camera"
            }
            className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 ${
              visionMode === "camera"
                ? "bg-white text-black"
                : "bg-white/10 text-white/80 hover:bg-white/15"
            }`}
          >
            {visionMode === "camera" ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleScreen}
            aria-label={
              visionMode === "screen" ? "Stop sharing screen" : "Share screen"
            }
            className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 ${
              visionMode === "screen"
                ? "bg-white text-black"
                : "bg-white/10 text-white/80 hover:bg-white/15"
            }`}
          >
            {visionMode === "screen" ? (
              <MonitorOff className="h-4 w-4" />
            ) : (
              <MonitorUp className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Scrollable shared voice + text messages */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 space-y-2.5">
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          return (
            <div
              key={msg.id}
              className={`flex w-full ${
                isUser ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-white ${
                  isUser ? "bg-white/15" : "bg-white/[0.06]"
                }`}
              >
                {msg.imageDataUrl && (
                  <img
                    src={msg.imageDataUrl}
                    alt="Attached"
                    className="mb-2 max-h-40 rounded-xl object-contain"
                  />
                )}
                {msg.text ? (
                  <ChatMessageContent text={msg.text} />
                ) : (
                  <span className="inline-flex items-center gap-1 py-0.5 text-white/70">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white [animation-delay:300ms]" />
                  </span>
                )}
              </div>
            </div>
          );
        })}
        <div ref={listEndRef} />
      </div>

      {/* Bottom area: error / attached image preview / single text box + send */}
      <div className="shrink-0 px-4 pt-1 pb-safe-call">
        {(errorText || attachError) && (
          <p role="alert" className="mb-1.5 text-xs text-white/80">
            {attachError || errorText}
          </p>
        )}

        {attachedImage && (
          <div className="mb-2 inline-flex items-start gap-1.5 rounded-xl bg-white/10 p-1.5">
            <img
              src={attachedImage.dataUrl}
              alt="Preview"
              className="h-14 w-14 rounded-lg object-cover"
            />
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              aria-label="Remove attached image"
              className="flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 rounded-2xl bg-white/10 px-2 py-1.5"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void handleFile(file);
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isStreaming}
            aria-label="Attach image"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <ImagePlus className="h-4 w-4" />
          </button>

          <input
            ref={textInputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onPaste={handlePaste}
            placeholder="Message JARVIS..."
            enterKeyHint="send"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
          />

          <button
            type="submit"
            disabled={isStreaming || (!inputText.trim() && !attachedImage)}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black transition-opacity hover:opacity-90 disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </form>
      </div>
    </section>
  );
}
