import type { Contact } from "../types/jarvis";

const CONTACTS_KEY = "jarvis_contacts_v1";

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/[^\d+]/g, "");
}

export function normalizeWhatsAppDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function loadContacts(): Contact[] {
  try {
    const raw = localStorage.getItem(CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is Contact =>
        c &&
        typeof c.id === "string" &&
        typeof c.name === "string" &&
        typeof c.phone === "string"
    );
  } catch {
    return [];
  }
}

export function saveContacts(contacts: Contact[]): void {
  try {
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(contacts));
  } catch {
    // Ignore storage quota errors
  }
}

export function findContactsByName(query: string): Contact[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const contacts = loadContacts();
  const exact = contacts.filter((c) => c.name.toLowerCase() === q);
  if (exact.length > 0) return exact;
  return contacts.filter((c) => c.name.toLowerCase().includes(q));
}

export function upsertContact(input: {
  name: string;
  phone: string;
  email?: string;
}): Contact {
  const contacts = loadContacts();
  const cleanName = input.name.trim();
  const cleanPhone = input.phone.trim();
  const cleanEmail = input.email?.trim() || undefined;

  const existingIdx = contacts.findIndex(
    (c) => c.name.toLowerCase() === cleanName.toLowerCase()
  );

  if (existingIdx >= 0) {
    const updated: Contact = {
      ...contacts[existingIdx],
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail ?? contacts[existingIdx].email,
    };
    contacts[existingIdx] = updated;
    saveContacts(contacts);
    return updated;
  }

  const created: Contact = {
    id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    phone: cleanPhone,
    email: cleanEmail,
  };
  contacts.push(created);
  saveContacts(contacts);
  return created;
}

export function deleteContactByName(name: string): Contact | null {
  const contacts = loadContacts();
  const q = name.trim().toLowerCase();
  const idx = contacts.findIndex((c) => c.name.toLowerCase() === q);
  const targetIdx =
    idx >= 0 ? idx : contacts.findIndex((c) => c.name.toLowerCase().includes(q));
  if (targetIdx < 0) return null;
  const [removed] = contacts.splice(targetIdx, 1);
  saveContacts(contacts);
  return removed;
}

interface ContactPickerNavigator {
  contacts?: {
    select?: (
      properties: string[],
      options?: { multiple?: boolean }
    ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
  };
}

export function isContactPickerSupported(): boolean {
  const nav = navigator as unknown as ContactPickerNavigator;
  return typeof nav.contacts?.select === "function";
}

export async function pickContactsFromDevice(): Promise<{
  supported: boolean;
  chosen: Contact[];
}> {
  const nav = navigator as unknown as ContactPickerNavigator;
  if (typeof nav.contacts?.select !== "function") {
    return { supported: false, chosen: [] };
  }

  const picked = await nav.contacts.select(["name", "tel"], { multiple: true });
  const added: Contact[] = [];

  for (const item of picked) {
    const rawName = item.name?.find((n) => n.trim().length > 0)?.trim() || "";
    const rawPhone = item.tel?.find((t) => t.trim().length > 0)?.trim() || "";
    if (!rawName || !rawPhone) continue;
    // Store only chosen names and phone numbers
    const saved = upsertContact({
      name: rawName,
      phone: rawPhone,
    });
    added.push(saved);
  }

  return { supported: true, chosen: added };
}

