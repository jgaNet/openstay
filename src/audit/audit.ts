import { randomUUID } from 'node:crypto';
import type { Database, Row } from '../database';

/**
 * The decisions an administrator takes, each of which has an entry in the audit log (request 67). Later requests add their own
 * actions to this list.
 */
export const DECISION_ACTIONS = [
  'report-dismissed',
  'report-upheld',
  'listing-reinstated',
  'account-suspended',
  'account-reinstated',
  'listing-verified',
  'claim-decided',
  'city-registration-set',
  'running-costs-set',
  'rates-set',
  'fee-pass-through-set',
  'city-tourist-tax-set',
  'city-night-cap-set',
  'terms-published',
  'payouts-paused',
  'payouts-resumed',
] as const;
export type DecisionAction = (typeof DECISION_ACTIONS)[number];

/** One entry of the audit log, as an administrator reads it. `note` is `null` for a decision that takes none. */
export interface AuditEntry {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
}

/** A decision as it is written: who took it, when, what, about what, and why. */
export interface Decision {
  at: string;
  adminId: string;
  action: DecisionAction;
  subjectId: string;
  note: string | null;
}

/**
 * Writes the entry of one administrator decision. It is called inside the transaction that takes the decision, after the
 * decision's refusals, so the entry is kept with the decision, or not at all: a refused decision writes nothing, and of two
 * servers taking the same decision only one takes it, and writes one entry.
 */
export async function recordDecision(database: Database, decision: Decision): Promise<void> {
  await database
    .prepare('INSERT INTO audit_log (id, at, admin_id, action, subject_id, note) VALUES (?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), decision.at, decision.adminId, decision.action, decision.subjectId, decision.note);
}

/** The audit log as an administrator reads it. Entries are only ever added: nothing here changes or removes one. */
export class AuditLog {
  constructor(private readonly database: Database) {}

  /** The entries about one subject, the oldest first (ties broken by the order they were written, so the order is the same on every read). */
  async about(subjectId: string): Promise<AuditEntry[]> {
    const rows = await this.database
      .prepare('SELECT id, at, admin_id, action, subject_id, note FROM audit_log WHERE subject_id = ? ORDER BY at, seq')
      .all(subjectId);
    return rows.map(entry);
  }
}

function entry(row: Row): AuditEntry {
  return {
    id: row.id as string,
    at: row.at as string,
    adminId: row.admin_id as string,
    action: row.action as string,
    subjectId: row.subject_id as string,
    note: (row.note as string | null) ?? null,
  };
}
