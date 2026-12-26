export type TopicKey =
  | "windows"
  | "mail"
  | "network"
  | "security"
  | "identity"
  | "linux"
  | "integration"
  | "video"
  | "general";

/** Checked in order, so "Active Directory" wins over a stray "Windows". */
const MATCHERS: [TopicKey, RegExp][] = [
  ["identity", /\b(active directory|entra|identity|mfa|sso|ldap)\b/],
  ["mail", /\b(m365|microsoft 365|office|outlook|exchange|teams|mailbox|email|sharepoint|owa)\b/],
  ["linux", /\b(linux|ubuntu|debian|rhel|ssh|systemd|docker|bash|lvm)\b/],
  ["network", /\b(network|networking|vpn|dns|dhcp|firewall|wi fi|wifi|router)\b/],
  ["security", /\b(security|bitlocker|defender|certificate|antivirus)\b/],
  ["integration", /\b(integration|integrations|servicenow|webhook|api)\b/],
  ["windows", /\b(windows|sysprep|powershell|registry|gpo|iis)\b/],
];

function match(text: string): TopicKey | null {
  const normalized = text.toLowerCase().replace(/[-_]+/g, " ");
  return MATCHERS.find(([, pattern]) => pattern.test(normalized))?.[0] ?? null;
}

/** Artwork topic for an article. The category decides; the title is the fallback. */
export function topicFor(
  category: { name: string } | null | undefined,
  title = "",
  fallback: TopicKey = "general",
): TopicKey {
  return (category ? match(category.name) : null) ?? match(title) ?? fallback;
}

/** Cover fill and the text color that stays above 4.5:1 on it. */
export const TOPIC_COVER: Record<TopicKey, { bg: string; ink: string }> = {
  windows: { bg: "#071B4D", ink: "#FFFFFF" },
  mail: { bg: "#B63A0B", ink: "#FFFFFF" },
  network: { bg: "#0B4F4A", ink: "#FFFFFF" },
  security: { bg: "#7F1D3A", ink: "#FFFFFF" },
  identity: { bg: "#BFD9F5", ink: "#0B1220" },
  linux: { bg: "#F2B632", ink: "#0B1220" },
  integration: { bg: "#3F4A1E", ink: "#FFFFFF" },
  video: { bg: "#123B5D", ink: "#FFFFFF" },
  general: { bg: "#22304A", ink: "#FFFFFF" },
};
