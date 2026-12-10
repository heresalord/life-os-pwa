// Pure helpers for send-email: authorization, validation, escaping, and
// localized (en/fr) template rendering. No Deno globals, so unit tests can
// import this module directly.

export type EmailLocale = "en" | "fr";

export const EMAIL_EVENT_TYPES = [
  "share.invited",
  "friend.request_received",
  "friend.request_accepted",
  "project.member_joined",
  "note.shared",
  "book.recommended",
  "finance.budget_warning",
  "budget_alert",
  "task.reminder",
  "message.received",
  "morning_reminder",
  "evening_reminder",
  "streak_alert",
  "weekly_review",
  "goal_milestone",
  "savings_goal_reached",
] as const;

const ALLOWED_VARIABLES = new Set([
  "sender_name",
  "member_name",
  "friend_name",
  "project_name",
  "item_type",
  "book_title",
  "title",
  "body",
  "percent",
  "current_spend",
  "daily_budget",
  "action_url",
  "locale",
  "task_count",
]);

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
 * Fail-closed authorization.
 * - If a dedicated internal secret is configured, it is required
 *   (x-kairo-internal-secret header); the service-role bearer is NOT accepted.
 * - Otherwise the exact service-role bearer is required (legacy transition).
 * - If neither is configured, every request is rejected.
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

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

export function sanitizeSubject(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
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

export function isSafeActionPath(path: string): boolean {
  if (!path || path.length > 512) return false;
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (path.includes("\\") || /[\u0000-\u0020\u007f]/.test(path)) return false;
  const pathname = path.split(/[?#]/)[0];
  if (pathname === "/") return true;
  return SAFE_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Resolve a caller-supplied action URL to an absolute URL on the app origin.
 * Absolute URLs are accepted only when same-origin; anything unsafe falls
 * back to the app root. Variables can never override the app origin.
 */
export function resolveActionUrl(appUrl: string, actionUrl: unknown): string {
  const base = appUrl.replace(/\/+$/, "");
  if (typeof actionUrl !== "string" || actionUrl.trim() === "") return base;
  const raw = actionUrl.trim();
  if (isSafeActionPath(raw)) return `${base}${raw}`;
  try {
    const parsed = new URL(raw);
    const baseParsed = new URL(base);
    if (parsed.origin === baseParsed.origin) {
      const path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      if (isSafeActionPath(path)) return `${base}${path}`;
    }
  } catch {
    // fall through to base
  }
  return base;
}

export function normalizeLocale(value: unknown): EmailLocale {
  return typeof value === "string" && value.toLowerCase().startsWith("fr")
    ? "fr"
    : "en";
}

export interface ValidatedEmailRequest {
  to: string;
  eventType: string;
  locale: EmailLocale;
  variables: Record<string, string>;
}

export function validateEmailRequest(
  payload: unknown,
): { ok: true; value: ValidatedEmailRequest } | { ok: false; error: string } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Invalid request body" };
  }
  const body = payload as Record<string, unknown>;
  const to = typeof body.to === "string" ? body.to.trim().toLowerCase() : "";
  if (
    to.length > 254 ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) ||
    /[\r\n]/.test(to)
  ) {
    return { ok: false, error: "Invalid recipient" };
  }
  const eventType = typeof body.event_type === "string" ? body.event_type : "";
  if (!(EMAIL_EVENT_TYPES as readonly string[]).includes(eventType)) {
    return { ok: false, error: "Unknown event type" };
  }
  const rawVars =
    body.variables && typeof body.variables === "object" && !Array.isArray(body.variables)
      ? (body.variables as Record<string, unknown>)
      : {};
  if (Object.keys(rawVars).length > 20) {
    return { ok: false, error: "Too many variables" };
  }
  const variables: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawVars)) {
    if (!ALLOWED_VARIABLES.has(key)) continue; // drop unknown keys
    if (typeof value === "string") {
      variables[key] = value.slice(0, key === "body" || key === "title" ? 1000 : 500);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      variables[key] = String(value);
    } else if (typeof value === "boolean") {
      variables[key] = String(value);
    }
    // objects/arrays/null are dropped
  }
  const locale = normalizeLocale(body.locale ?? variables.locale);
  return { ok: true, value: { to, eventType, locale, variables } };
}

interface Copy {
  subject: string;
  heading: string;
  body: string;
  cta: string;
}

const ITEM_TYPE_LABELS: Record<EmailLocale, Record<string, string>> = {
  en: { project: "project", task: "task", inbox: "inbox item" },
  fr: { project: "projet", task: "tâche", inbox: "élément" },
};

const COPY: Record<string, Record<EmailLocale, Copy>> = {
  "share.invited": {
    en: {
      subject: "{{sender_name}} invited you to collaborate on Kairo",
      heading: "You've been invited to collaborate",
      body: "{{sender_name}} invited you to collaborate on a {{item_type}}.",
      cta: "View invitation",
    },
    fr: {
      subject: "{{sender_name}} vous a invité à collaborer sur Kairo",
      heading: "Vous avez été invité à collaborer",
      body: "{{sender_name}} vous a invité à collaborer sur un {{item_type}}.",
      cta: "Voir l'invitation",
    },
  },
  "friend.request_received": {
    en: {
      subject: "{{sender_name}} wants to connect with you on Kairo",
      heading: "New friend request",
      body: "{{sender_name}} sent you a friend request on Kairo.",
      cta: "View request",
    },
    fr: {
      subject: "{{sender_name}} souhaite se connecter avec vous sur Kairo",
      heading: "Nouvelle demande d'ami",
      body: "{{sender_name}} vous a envoyé une demande d'ami sur Kairo.",
      cta: "Voir la demande",
    },
  },
  "friend.request_accepted": {
    en: {
      subject: "{{friend_name}} accepted your friend request on Kairo",
      heading: "You're now connected",
      body: "{{friend_name}} accepted your friend request. You can now share resources with each other.",
      cta: "View friends",
    },
    fr: {
      subject: "{{friend_name}} a accepté votre demande d'ami sur Kairo",
      heading: "Vous êtes maintenant connectés",
      body: "{{friend_name}} a accepté votre demande d'ami. Vous pouvez désormais partager des ressources.",
      cta: "Voir vos amis",
    },
  },
  "project.member_joined": {
    en: {
      subject: "{{member_name}} joined \"{{project_name}}\" on Kairo",
      heading: "New project member",
      body: "{{member_name}} accepted your invite and joined \"{{project_name}}\".",
      cta: "View project",
    },
    fr: {
      subject: "{{member_name}} a rejoint « {{project_name}} » sur Kairo",
      heading: "Nouveau membre du projet",
      body: "{{member_name}} a accepté votre invitation et a rejoint « {{project_name}} ».",
      cta: "Voir le projet",
    },
  },
  "note.shared": {
    en: {
      subject: "{{sender_name}} shared a note with you on Kairo",
      heading: "A note was shared with you",
      body: "{{sender_name}} shared a note with you on Kairo.",
      cta: "Open note",
    },
    fr: {
      subject: "{{sender_name}} a partagé une note avec vous sur Kairo",
      heading: "Une note a été partagée avec vous",
      body: "{{sender_name}} a partagé une note avec vous sur Kairo.",
      cta: "Ouvrir la note",
    },
  },
  "book.recommended": {
    en: {
      subject: "{{sender_name}} recommended a book to you on Kairo",
      heading: "Book recommendation",
      body: "{{sender_name}} recommended \"{{book_title}}\" to you.",
      cta: "View recommendation",
    },
    fr: {
      subject: "{{sender_name}} vous a recommandé un livre sur Kairo",
      heading: "Recommandation de livre",
      body: "{{sender_name}} vous a recommandé « {{book_title}} ».",
      cta: "Voir la recommandation",
    },
  },
  "finance.budget_warning": {
    en: {
      subject: "Budget warning — you've used {{percent}}% of your daily budget",
      heading: "Budget warning",
      body: "You've used {{percent}}% of your daily budget ({{current_spend}} of {{daily_budget}}).",
      cta: "View finance",
    },
    fr: {
      subject: "Alerte budget — vous avez utilisé {{percent}} % de votre budget quotidien",
      heading: "Alerte budget",
      body: "Vous avez utilisé {{percent}} % de votre budget quotidien ({{current_spend}} sur {{daily_budget}}).",
      cta: "Voir vos finances",
    },
  },
  "task.reminder": {
    en: {
      subject: "Task reminder from Kairo",
      heading: "{{title}}",
      body: "{{body}}",
      cta: "View tasks",
    },
    fr: {
      subject: "Rappel de tâches Kairo",
      heading: "{{title}}",
      body: "{{body}}",
      cta: "Voir vos tâches",
    },
  },
  "message.received": {
    en: {
      subject: "New message on Kairo",
      heading: "New message",
      body: "{{sender_name}} sent you a message on Kairo.",
      cta: "Open messages",
    },
    fr: {
      subject: "Nouveau message sur Kairo",
      heading: "Nouveau message",
      body: "{{sender_name}} vous a envoyé un message sur Kairo.",
      cta: "Ouvrir les messages",
    },
  },
};

const GENERIC_COPY: Record<EmailLocale, Copy> = {
  en: {
    subject: "{{title}}",
    heading: "{{title}}",
    body: "{{body}}",
    cta: "Open Kairo",
  },
  fr: {
    subject: "{{title}}",
    heading: "{{title}}",
    body: "{{body}}",
    cta: "Ouvrir Kairo",
  },
};

const FOOTER: Record<EmailLocale, string> = {
  en: "Manage your notification preferences in Settings → Notifications.",
  fr: "Gérez vos préférences de notification dans Réglages → Notifications.",
};

function fill(
  template: string,
  vars: Record<string, string>,
  transform: (value: string) => string,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) =>
    transform(vars[key] ?? ""),
  );
}

export function buildEmail(
  eventType: string,
  locale: EmailLocale,
  rawVariables: Record<string, string>,
  appUrl: string,
): { subject: string; html: string; text: string } {
  const vars: Record<string, string> = { ...rawVariables };
  if (vars.item_type) {
    vars.item_type =
      ITEM_TYPE_LABELS[locale][vars.item_type] ?? ITEM_TYPE_LABELS[locale].project;
  }
  if (vars.percent !== undefined) {
    const parsed = Number(vars.percent);
    vars.percent = Number.isFinite(parsed)
      ? String(Math.min(100, Math.max(0, Math.round(parsed))))
      : "0";
  }
  vars.title = vars.title || "Kairo";
  vars.sender_name = vars.sender_name || (locale === "fr" ? "Quelqu'un" : "Someone");
  vars.member_name = vars.member_name || vars.sender_name;
  vars.friend_name = vars.friend_name || vars.sender_name;

  const copy = (COPY[eventType === "budget_alert" ? "finance.budget_warning" : eventType] ?? GENERIC_COPY)[locale];
  const actionUrl = resolveActionUrl(appUrl, vars.action_url);
  const settingsUrl = `${appUrl.replace(/\/+$/, "")}/settings`;

  const subject = sanitizeSubject(fill(copy.subject, vars, (v) => v)) || "Kairo";
  const headingHtml = fill(copy.heading, vars, escapeHtml);
  const bodyHtml = fill(copy.body, vars, escapeHtml);
  const ctaHtml = escapeHtml(copy.cta);
  const footerHtml = escapeHtml(FOOTER[locale]);

  const html = `<!DOCTYPE html><html lang="${locale}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title>
<style>body{margin:0;padding:0;background:#0f0f12;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#e2e2e8}.wrap{max-width:520px;margin:40px auto;background:#1a1a22;border:1px solid #2a2a35;border-radius:16px;overflow:hidden}.header{padding:32px 32px 24px;background:linear-gradient(135deg,#1e1e2e,#252533)}.logo{font-size:22px;font-weight:700;color:#fff}.logo span{color:#7c6af7}.body{padding:28px 32px 32px}h1{margin:0 0 12px;font-size:20px;font-weight:600;color:#fff}p{margin:0 0 20px;font-size:15px;line-height:1.65;color:#9898b0}.btn{display:inline-block;padding:13px 28px;background:#7c6af7;color:#fff;text-decoration:none;border-radius:10px;font-size:15px;font-weight:600}.footer{padding:20px 32px;border-top:1px solid #2a2a35;font-size:12px;color:#55556a;text-align:center}</style></head><body>
<div class="wrap"><div class="header"><div class="logo">K<span>·</span>airo</div></div>
<div class="body"><h1>${headingHtml}</h1><p>${bodyHtml}</p>
<a href="${escapeAttr(actionUrl)}" class="btn">${ctaHtml} →</a></div>
<div class="footer">${footerHtml}<br><a href="${escapeAttr(settingsUrl)}" style="color:#7c6af7">${escapeHtml(settingsUrl)}</a></div>
</div></body></html>`;

  const text = [
    fill(copy.heading, vars, (v) => v),
    "",
    fill(copy.body, vars, (v) => v),
    "",
    `${copy.cta}: ${actionUrl}`,
    "",
    `${FOOTER[locale]} ${settingsUrl}`,
  ].join("\n");

  return { subject, html, text };
}
