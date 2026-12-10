// Pure helpers for recover-account. No Deno globals; unit-testable.

/**
 * Consistent password policy for recovery. NOTE: this is stricter than the
 * current client checks (8 chars in SignInPage, 6 in SettingsPage); the
 * client must be updated to 12+ so users are not surprised. Documented in
 * the security slice report.
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export function validateNewPassword(
  password: unknown,
  email: string,
): { ok: true } | { ok: false; error: string } {
  if (
    typeof password !== "string" ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return {
      ok: false,
      error: `New password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }
  const localPart = email.split("@")[0]?.toLowerCase() ?? "";
  if (localPart.length >= 4 && password.toLowerCase().includes(localPart)) {
    return { ok: false, error: "New password must not contain your email name." };
  }
  return { ok: true };
}

export interface ValidatedRecoveryRequest {
  email: string;
  words: string[];
  newPassword: string;
}

export function validateRecoveryRequest(
  payload: unknown,
): { ok: true; value: ValidatedRecoveryRequest } | { ok: false; error: string } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Invalid request." };
  }
  const body = payload as Record<string, unknown>;
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (
    email.length > 254 ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
  ) {
    return { ok: false, error: "Invalid email or recovery phrase." };
  }
  if (typeof body.phrase !== "string" || body.phrase.length > 512) {
    return { ok: false, error: "Invalid email or recovery phrase." };
  }
  const words = body.phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (
    words.length !== 12 ||
    words.some((w) => !/^[a-z]{2,16}$/.test(w))
  ) {
    return { ok: false, error: "Invalid email or recovery phrase." };
  }
  const passwordCheck = validateNewPassword(body.new_password, email);
  if (!passwordCheck.ok) {
    return { ok: false, error: passwordCheck.error };
  }
  return {
    ok: true,
    value: { email, words, newPassword: body.new_password as string },
  };
}

export function normalizeRecoveryPhrase(words: string[], email: string): string {
  return `${words.map((w) => w.toLowerCase().trim()).join(" ")}:${email.toLowerCase().trim()}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function clientIpFromHeaders(
  getHeader: (name: string) => string | null,
): string {
  const forwarded = getHeader("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return (
    getHeader("cf-connecting-ip")?.trim().slice(0, 64) ||
    getHeader("x-real-ip")?.trim().slice(0, 64) ||
    "unknown"
  );
}
