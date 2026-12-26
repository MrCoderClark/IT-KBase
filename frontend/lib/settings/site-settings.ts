/** Cobalt tuned for WCAG AA 4.5:1 on --canvas (#F6F8FB) at 13px. */
export const DEFAULT_ACCENT = "#1A5AE0";
export const DEFAULT_VERSION_RETENTION_DAYS = 365;
/** Spec 20 Q2 decision 2026-11-17: 30 days, admin-configurable (1–365). */
export const DEFAULT_CONVERSATION_RETENTION_DAYS = 30;
export const SITE_SETTING_ID = "default";

const ACCENT = /^#[0-9A-Fa-f]{6}$/;
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

export type SiteSettings = {
  accentHex: string;
  logoUrl: string | null;
  versionRetentionDays: number;
  conversationRetentionDays: number;
  allowedEmailDomains: string[];
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  accentHex: DEFAULT_ACCENT,
  logoUrl: null,
  versionRetentionDays: DEFAULT_VERSION_RETENTION_DAYS,
  conversationRetentionDays: DEFAULT_CONVERSATION_RETENTION_DAYS,
  allowedEmailDomains: [],
};

export function parseAccent(raw: string): string | null {
  const value = raw.trim();
  if (!ACCENT.test(value)) return null;
  return value.toUpperCase();
}

export function parseRetentionDays(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const days = Number(raw);
  if (days < 30 || days > 3650) return null;
  return days;
}

/**
 * Conversation retention range (spec 20 Q2). Narrower than version retention
 * because conversations are personal-ish history, not audit records.
 */
export function parseConversationRetentionDays(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const days = Number(raw);
  if (days < 1 || days > 365) return null;
  return days;
}

export function parseLogoUrl(raw: string): { ok: true; logoUrl: string | null } | { ok: false } {
  const value = raw.trim();
  if (!value) return { ok: true, logoUrl: null };
  if (value.length > 500) return { ok: false };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false };
  return { ok: true, logoUrl: url.toString() };
}

export function parseEmailDomains(raw: string): { ok: true; domains: string[] } | { ok: false } {
  const parts = raw
    .split(/[\s,]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const domains = [...new Set(parts)];
  if (domains.length > 20) return { ok: false };
  if (domains.some((domain) => domain.length > 253 || !DOMAIN.test(domain))) return { ok: false };
  return { ok: true, domains };
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG contrast between two `#RRGGBB` colors. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Dark theme's lightest text background: --surface-muted. */
const DARK_SURFACE = "#111A2E";

export function accentTokens(hex: string): {
  accent: string;
  hover: string;
  soft: string;
  ring: string;
  /** The accent mixed toward white until it reads as text on dark surfaces. */
  onDark: string;
} {
  const parsed = parseAccent(hex) ?? DEFAULT_ACCENT;
  const n = Number.parseInt(parsed.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const darken = (channel: number) => Math.max(0, Math.round(channel * 0.88));
  const toHex = (red: number, green: number, blue: number) =>
    `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  let onDark = parsed;
  for (let mix = 0.05; contrastRatio(onDark, DARK_SURFACE) < 6 && mix <= 1; mix += 0.05) {
    const lighten = (channel: number) => Math.round(channel + (255 - channel) * mix);
    onDark = toHex(lighten(r), lighten(g), lighten(b));
  }
  return {
    accent: parsed,
    hover: toHex(darken(r), darken(g), darken(b)),
    soft: `rgba(${r}, ${g}, ${b}, 0.12)`,
    ring: `rgba(${r}, ${g}, ${b}, 0.45)`,
    onDark,
  };
}
