import type {
  JarvisEmotion,
  MemoryCategory,
  MemoryEntry,
  RecentConversationSummary,
} from "../types/jarvis";

const MEMORIES_STORAGE_KEY = "jarvis_memories_v1";
const RECENT_TOPICS_STORAGE_KEY = "jarvis_recent_topics_v1";

const VALID_CATEGORIES = new Set<MemoryCategory>([
  "personal",
  "preference",
  "goal",
  "relationship",
  "context",
  "general",
]);

const VALID_EMOTIONS = new Set<JarvisEmotion>([
  "calm",
  "warm",
  "happy",
  "excited",
  "empathetic",
  "focused",
  "playful",
  "concerned",
]);

export function normalizeEmotion(raw?: string | null): JarvisEmotion {
  const val = (raw || "").trim().toLowerCase() as JarvisEmotion;
  return VALID_EMOTIONS.has(val) ? val : "calm";
}

function normalizeCategory(raw?: string | null): MemoryCategory {
  const val = (raw || "").trim().toLowerCase() as MemoryCategory;
  return VALID_CATEGORIES.has(val) ? val : "general";
}

function containsSensitiveSecret(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("ya29.") ||
    lower.includes("aiza") ||
    lower.includes("bearer ") ||
    lower.includes("access_token")
  );
}

export function loadMemories(): MemoryEntry[] {
  try {
    const raw = localStorage.getItem(MEMORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is MemoryEntry =>
          Boolean(m) &&
          typeof m.id === "string" &&
          typeof m.key === "string" &&
          typeof m.fact === "string" &&
          typeof m.updatedAt === "number"
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function saveMemories(entries: MemoryEntry[]): void {
  try {
    localStorage.setItem(
      MEMORIES_STORAGE_KEY,
      JSON.stringify(entries.slice(0, 80))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertMemory(input: {
  key: string;
  fact: string;
  category?: string;
  emotion?: string;
}): MemoryEntry | null {
  const cleanKey = input.key.trim().slice(0, 80);
  const cleanFact = input.fact.trim().slice(0, 320);
  if (!cleanKey || !cleanFact) return null;
  if (containsSensitiveSecret(cleanFact) || containsSensitiveSecret(cleanKey)) {
    return null;
  }

  const category = normalizeCategory(input.category);
  const emotion = input.emotion ? normalizeEmotion(input.emotion) : undefined;
  const current = loadMemories();
  const existingIdx = current.findIndex(
    (m) => m.key.toLowerCase() === cleanKey.toLowerCase()
  );

  const now = Date.now();
  if (existingIdx >= 0) {
    const updated: MemoryEntry = {
      ...current[existingIdx],
      key: cleanKey,
      fact: cleanFact,
      category,
      emotion: emotion ?? current[existingIdx].emotion,
      updatedAt: now,
    };
    current[existingIdx] = updated;
    current.sort((a, b) => b.updatedAt - a.updatedAt);
    saveMemories(current);
    return updated;
  }

  const created: MemoryEntry = {
    id: `mem_${now}_${Math.random().toString(36).slice(2, 7)}`,
    key: cleanKey,
    fact: cleanFact,
    category,
    emotion,
    updatedAt: now,
  };
  const next = [created, ...current].slice(0, 80);
  saveMemories(next);
  return created;
}

export function searchMemories(query?: string): MemoryEntry[] {
  const all = loadMemories();
  const q = (query || "").trim().toLowerCase();
  if (!q) return all;

  const tokens = q.split(/\s+/).filter(Boolean);
  return all.filter((m) => {
    const haystack = `${m.key} ${m.fact} ${m.category}`.toLowerCase();
    return haystack.includes(q) || tokens.some((t) => haystack.includes(t));
  });
}

export function deleteMemory(query: string): MemoryEntry | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const all = loadMemories();
  const exactIdx = all.findIndex(
    (m) => m.id === query || m.key.toLowerCase() === q
  );
  const matchIdx =
    exactIdx >= 0
      ? exactIdx
      : all.findIndex(
          (m) =>
            m.key.toLowerCase().includes(q) || m.fact.toLowerCase().includes(q)
        );
  if (matchIdx < 0) return null;
  const [removed] = all.splice(matchIdx, 1);
  saveMemories(all);
  return removed;
}

export function clearAllMemories(): void {
  try {
    localStorage.removeItem(MEMORIES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadRecentTopics(): RecentConversationSummary[] {
  try {
    const raw = localStorage.getItem(RECENT_TOPICS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentConversationSummary =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.timestamp === "string" &&
        typeof item.summary === "string"
    );
  } catch {
    return [];
  }
}

export function saveConversationTopic(
  summary: string,
  emotion?: JarvisEmotion
): RecentConversationSummary[] {
  const clean = summary.trim().replace(/\s+/g, " ").slice(0, 260);
  if (!clean || containsSensitiveSecret(clean)) {
    return loadRecentTopics();
  }

  const current = loadRecentTopics();
  const entry: RecentConversationSummary = {
    id: `topic_${Date.now()}`,
    timestamp: new Date().toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
    summary: clean,
    emotion,
  };
  const next = [entry, ...current].slice(0, 6);
  try {
    localStorage.setItem(RECENT_TOPICS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
