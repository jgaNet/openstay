import { S, words } from '@web/lib/akoste';

/** An approval as its account reads it (GET /accounts/me/approvals, ADR 100, 119). */
export type Approval = {
  id: string;
  operation: string;
  intentionId: string;
  status: string;
  arguments?: Record<string, unknown> | null;
  client?: { id?: string; name?: string } | null;
  requestedAt: string;
  expiresAt: string;
  result?: Record<string, any> | null;
  error?: { name?: string } | null;
};

/** Statuses as the API answers them (ADR 119), and the earlier words of ADR 100 read the same way. */
export const statusOf = (a: Approval): string =>
  (({ requested: 'pending', used: 'executed' }) as Record<string, string>)[a.status] || a.status;

/** A feature's beneficiary (the feature-reservations storm), as a decision carries it: { kind, id }, or written `kind:id`. */
export function beneficiary(b: unknown): string {
  const T = words();
  const [kind, id] =
    b && typeof b === 'object'
      ? [(b as { kind: string }).kind, (b as { id: string }).id]
      : String(b).includes(':')
        ? String(b).split(/:(.*)/)
        : ['', String(b)];
  const named = T.beneficiaryKinds?.[kind];
  return named ? named.replace('{id}', id) : String(id);
}

export const money = (cents: number, currency: string): string => S().money(cents, currency, words().locale);
export const day = (iso: string): string => S().day(iso, words().locale);
export const when = (iso: string): string => S().when(iso, words().locale);
