import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type { ActivityEntry, Contact, MemoryEntry } from "../types/jarvis";

interface HiddenActivityDrawerProps {
  open: boolean;
  onClose: () => void;
  activities: ActivityEntry[];
  contacts: Contact[];
  onAddContact: (input: { name: string; phone: string; email?: string }) => void;
  onDeleteContact: (name: string) => void;
  memories: MemoryEntry[];
  onAddMemory: (input: { key: string; fact: string; category?: string }) => void;
  onDeleteMemory: (id: string) => void;
  gmailUserEmail: string | null;
  onSignOutGmail: () => void;
}

export function HiddenActivityDrawer({
  open,
  onClose,
  activities,
  contacts,
  onAddContact,
  onDeleteContact,
  memories,
  onAddMemory,
  onDeleteMemory,
  gmailUserEmail,
  onSignOutGmail,
}: HiddenActivityDrawerProps) {
  const [tab, setTab] = useState<"log" | "contacts" | "memories">("log");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [memKey, setMemKey] = useState("");
  const [memFact, setMemFact] = useState("");

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    onAddContact({
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim() || undefined,
    });
    setName("");
    setPhone("");
    setEmail("");
  };

  const handleAddMem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memKey.trim() || !memFact.trim()) return;
    onAddMemory({
      key: memKey.trim(),
      fact: memFact.trim(),
      category: "general",
    });
    setMemKey("");
    setMemFact("");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Activity Log, Contacts, and Memories"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center"
    >
      <div className="flex max-h-[82dvh] w-full max-w-md flex-col rounded-t-3xl border border-white/15 bg-neutral-950 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab("log")}
              className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium transition-colors ${
                tab === "log"
                  ? "bg-white text-black"
                  : "text-white/65 hover:text-white"
              }`}
            >
              Log ({activities.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("contacts")}
              className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium transition-colors ${
                tab === "contacts"
                  ? "bg-white text-black"
                  : "text-white/65 hover:text-white"
              }`}
            >
              Contacts ({contacts.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("memories")}
              className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium transition-colors ${
                tab === "memories"
                  ? "bg-white text-black"
                  : "text-white/65 hover:text-white"
              }`}
            >
              Memory ({memories.length})
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex h-10 w-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === "log" ? (
            <div className="space-y-3">
              {gmailUserEmail && (
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-xs">
                  <span className="truncate text-white/80">
                    Gmail: {gmailUserEmail}
                  </span>
                  <button
                    type="button"
                    onClick={onSignOutGmail}
                    className="shrink-0 font-medium text-red-400 hover:underline"
                  >
                    Disconnect
                  </button>
                </div>
              )}

              {activities.length === 0 ? (
                <p className="py-8 text-center text-xs text-white/45">
                  No tool calls recorded in this session yet.
                </p>
              ) : (
                activities.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-white">
                        {entry.toolName}
                      </span>
                      <span className="font-mono text-[11px] text-white/50">
                        {entry.timestamp} · {entry.status}
                      </span>
                    </div>
                    {entry.argsSummary && (
                      <p className="mt-1 break-words text-white/65">
                        {entry.argsSummary}
                      </p>
                    )}
                    {entry.outcome && (
                      <p className="mt-1 break-words text-white/85">
                        {entry.outcome}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : tab === "contacts" ? (
            <div className="space-y-4">
              <form onSubmit={handleAdd} className="space-y-2">
                <input
                  type="text"
                  placeholder="Name (e.g. Mom)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="tel"
                    placeholder="Phone (+15551234567)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-white px-3.5 text-xs font-medium text-black"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Save
                  </button>
                </div>
                <input
                  type="email"
                  placeholder="Email (optional)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                />
              </form>

              <div className="space-y-2">
                {contacts.length === 0 ? (
                  <p className="py-4 text-center text-xs text-white/45">
                    No saved contacts yet. Tell JARVIS to add one or add above.
                  </p>
                ) : (
                  contacts.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">
                          {c.name}
                        </p>
                        <p className="truncate text-white/60">
                          {c.phone}
                          {c.email ? ` · ${c.email}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteContact(c.name)}
                        aria-label={`Delete ${c.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleAddMem} className="space-y-2">
                <input
                  type="text"
                  placeholder="Topic (e.g. Favorite Coffee)"
                  value={memKey}
                  onChange={(e) => setMemKey(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Fact (e.g. Drinks black espresso)"
                    value={memFact}
                    onChange={(e) => setMemFact(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black px-3 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-white px-3.5 text-xs font-medium text-black"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Save
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {memories.length === 0 ? (
                  <p className="py-4 text-center text-xs text-white/45">
                    No saved memories yet. Tell JARVIS something to remember.
                  </p>
                ) : (
                  memories.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">
                          {m.key}
                        </p>
                        <p className="break-words text-white/70">{m.fact}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(m.id)}
                        aria-label={`Delete memory ${m.key}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
