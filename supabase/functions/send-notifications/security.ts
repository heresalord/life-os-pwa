// Pure helpers for send-notifications. No Deno globals; unit-testable.

export type NotifyLocale = "en" | "fr";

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

export function normalizeLocale(value: unknown): NotifyLocale {
  return typeof value === "string" && value.toLowerCase().startsWith("fr")
    ? "fr"
    : "en";
}

export type ReminderKind =
  | "morning"
  | "evening"
  | "tasks_today"
  | "tasks_overdue"
  | "streak"
  | "weekly";

const COPY: Record<
  ReminderKind,
  Record<NotifyLocale, { title: string; body: string }>
> = {
  morning: {
    en: { title: "Good morning", body: "Ready to set your intent for today?" },
    fr: { title: "Bonjour", body: "Prêt à définir votre intention du jour ?" },
  },
  evening: {
    en: {
      title: "Time to reflect",
      body: "How did today go? Log your win of the day.",
    },
    fr: {
      title: "Moment de réflexion",
      body: "Comment s'est passée votre journée ? Notez votre réussite du jour.",
    },
  },
  tasks_today: {
    en: { title: "Tasks for today", body: "You have {{count}} task(s) scheduled today." },
    fr: { title: "Tâches du jour", body: "Vous avez {{count}} tâche(s) prévue(s) aujourd'hui." },
  },
  tasks_overdue: {
    en: { title: "Overdue tasks", body: "You have {{count}} overdue task(s) waiting." },
    fr: { title: "Tâches en retard", body: "Vous avez {{count}} tâche(s) en retard." },
  },
  streak: {
    en: {
      title: "Streak at risk",
      body: "Protect your streak: {{habits}} still needs a check-in today.",
    },
    fr: {
      title: "Série en danger",
      body: "Protégez votre série : {{habits}} attend encore votre pointage du jour.",
    },
  },
  weekly: {
    en: { title: "Weekly review", body: "Time to look back at your week." },
    fr: { title: "Revue hebdomadaire", body: "C'est le moment de faire le bilan de votre semaine." },
  },
};

export function reminderCopy(
  kind: ReminderKind,
  locale: NotifyLocale,
  vars: { count?: number; habits?: string } = {},
): { title: string; body: string } {
  const copy = COPY[kind][locale];
  return {
    title: copy.title,
    body: copy.body
      .replace("{{count}}", String(vars.count ?? 0))
      .replace("{{habits}}", vars.habits ?? ""),
  };
}
