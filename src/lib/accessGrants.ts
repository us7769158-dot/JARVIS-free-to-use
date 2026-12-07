export type AccessKind =
  | "email"
  | "contacts"
  | "browser"
  | "microphone"
  | "camera";

export type AccessGrants = Record<AccessKind, boolean>;

const GRANTS_STORAGE_KEY = "jarvis_access_grants_v1";

const DEFAULT_GRANTS: AccessGrants = {
  email: false,
  contacts: false,
  browser: false,
  microphone: false,
  camera: false,
};

export function loadAccessGrants(): AccessGrants {
  try {
    const raw = localStorage.getItem(GRANTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GRANTS };
    const parsed = JSON.parse(raw) as Partial<Record<AccessKind, unknown>>;
    return {
      email: parsed.email === true,
      contacts: parsed.contacts === true,
      browser: parsed.browser === true,
      microphone: parsed.microphone === true,
      camera: parsed.camera === true,
    };
  } catch {
    return { ...DEFAULT_GRANTS };
  }
}

export function saveAccessGrant(
  kind: AccessKind,
  granted: boolean
): AccessGrants {
  const next: AccessGrants = {
    ...loadAccessGrants(),
    [kind]: granted,
  };
  try {
    localStorage.setItem(GRANTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
