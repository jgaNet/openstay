/**
 * An email as a log may write it: its first letter and its domain, never the whole address (hardening PR 17). A log is read by
 * whoever runs the servers and kept where they keep logs; the operator who named the address in DEMO_EMAILS or TESTER_EMAILS
 * finds it from its first letter and its domain, and nobody else reads it there.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** What marking the accounts a configuration names answered, as a log may write it: the skipped addresses masked. */
export function maskedMarking(data: unknown): Record<string, unknown> {
  const { marked, skipped } = (data ?? {}) as { marked?: string[]; skipped?: { email: string; why: string }[] };
  return {
    marked: marked ?? [],
    skipped: (skipped ?? []).map(({ email, why }) => ({ email: maskEmail(email), why })),
  };
}
