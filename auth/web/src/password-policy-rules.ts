// Client-safe constants for the password policy. Lives in its own file so a
// React Client Component can import { PASSWORD_POLICY_RULES } without pulling
// in node:crypto (which the enforcement code in ./password-policy.ts needs).

/** Human-facing rules for forms. Keep in sync with the checks in ./password-policy.ts and Docs/specs/07-security.md. */
export const PASSWORD_POLICY_RULES = [
  "At least 12 characters",
  "At least three of: uppercase, lowercase, a digit, a symbol",
  "Strong enough to avoid common words and simple patterns",
  "Not found in a known breach list",
] as const;

export const PASSWORD_POLICY_SUMMARY =
  "Use at least 12 characters, three character classes, a strong rating, and a password that is not in a known breach.";
