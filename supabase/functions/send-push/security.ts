// Pure helpers for send-push. No Deno globals; unit-testable.

export type PushLocale = "en" | "fr";

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Fail-closed internal authorization: dedicated internal secret header when
 * configured, otherwise the exact service-role bearer, otherwise reject all.
 */
export function isAuthorizedRequest(
  getHeader: (name: string) => string | null,
  internalSecret: string,
  serviceKey: string,
): boolean {
  if (internalSecret) {
    const presented = getHeader("x-kairo-internal-secret")?.trim() ?? "";
    return presented.length > 0 && constantTimeEqual(presented, internalSecret);
  }
  if (serviceKey) {
    const presented = getHeader("authorization")?.trim() ?? "";
    return constantTimeEqual(presented, `Bearer ${serviceKey}`);
  }
  return false;
}

const SAFE_PATH_PREFIXES = [
  "/projects",
  "/tasks",
  "/friends",
  "/finance",
  "/messages",
  "/notes",
  "/books",
  "/goals",
  "/day",
  "/settings",
  "/inbox",
  "/agenda",
  "/profile",
  "/more",
  "/trash",
];

/** Only same-app relative paths may be used as notification targets. */
export function safePushUrl(value: unknown): string {
  if (typeof value !== "string") return "/";
  const path = value.trim();
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    path.length > 512 ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0020\u007f]/.test(path)
  ) {
    return "/";
  }
  const pathname = path.split(/[?#]/)[0];
  if (pathname === "/") return path;
  return SAFE_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
    ? path
    : "/";
}

export function normalizeLocale(value: unknown): PushLocale {
  return typeof value === "string" && value.toLowerCase().startsWith("fr")
    ? "fr"
    : "en";
}

const DEFAULT_COPY: Record<string, Record<PushLocale, { title: string; body: string }>> = {
  morning: {
    en: { title: "Good morning", body: "Ready to set your intent for today?" },
    fr: { title: "Bonjour", body: "Prêt à définir votre intention du jour ?" },
  },
  night: {
    en: { title: "Time to reflect", body: "How did today go? Log your win of the day." },
    fr: { title: "Moment de réflexion", body: "Comment s'est passée votre journée ? Notez votre réussite du jour." },
  },
  generic: {
    en: { title: "Kairo", body: "You have a new update." },
    fr: { title: "Kairo", body: "Vous avez une nouvelle notification." },
  },
};

export function defaultPushCopy(
  type: unknown,
  locale: PushLocale,
): { title: string; body: string } {
  const key = type === "morning" || type === "night" ? type : "generic";
  return DEFAULT_COPY[key][locale];
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ValidatedPushRequest {
  userIds: string[];
  type: string | null;
  title: string | null;
  body: string | null;
  url: string;
}

export function validatePushRequest(
  payload: unknown,
): { ok: true; value: ValidatedPushRequest } | { ok: false; error: string } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Invalid request body" };
  }
  const root = payload as Record<string, unknown>;
  const data =
    root.record && typeof root.record === "object" && !Array.isArray(root.record)
      ? (root.record as Record<string, unknown>)
      : root;

  const rawIds: unknown[] = Array.isArray(data.user_ids)
    ? data.user_ids
    : data.user_id
      ? [data.user_id]
      : [];
  if (rawIds.length === 0 || rawIds.length > 500) {
    return { ok: false, error: "Invalid target users" };
  }
  const userIds: string[] = [];
  for (const id of rawIds) {
    if (typeof id !== "string" || !UUID_RE.test(id)) {
      return { ok: false, error: "Invalid target users" };
    }
    if (!userIds.includes(id)) userIds.push(id);
  }

  const title =
    typeof data.title === "string" ? data.title.trim().slice(0, 200) : null;
  const bodyText =
    typeof data.body === "string"
      ? data.body.trim().slice(0, 1000)
      : typeof data.message === "string"
        ? data.message.trim().slice(0, 1000)
        : null;
  const type = typeof data.type === "string" ? data.type.slice(0, 100) : null;

  return {
    ok: true,
    value: {
      userIds,
      type,
      title: title || null,
      body: bodyText || null,
      url: safePushUrl(data.action_url ?? data.url),
    },
  };
}
