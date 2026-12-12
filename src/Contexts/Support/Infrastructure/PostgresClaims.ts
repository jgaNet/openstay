import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ClaimAlreadyOpen } from '@Contexts/Support/Domain/Claim/ClaimExceptions';
import { Claim } from '@Contexts/Support/Domain/Claim/Claim';
import { ClaimKind, ClaimSnapshot, ClaimStatus, DecisionOutcome, OpenedBy } from '@Contexts/Support/Domain/Claim/DTOs';
import { IClaimRepository } from '@Contexts/Support/Domain/Claim/Ports/IClaimRepository';

import { SUPPORT_SCHEMA } from './SupportSchema';

/** One claim row, as the database keeps it. */
export type ClaimRow = {
  id: string;
  booking_id: string;
  kind: ClaimKind | null;
  opened_by: OpenedBy;
  opened_by_id: string;
  amount: number;
  description: string;
  created_at: string;
  answer_text: string | null;
  answer_by: string | null;
  answer_at: string | null;
  decision_outcome: DecisionOutcome | null;
  decision_note: string | null;
  decision_by: string | null;
  decision_at: string | null;
  decision_amount: number | null;
  status: ClaimStatus;
  version: number;
};

/** A row as the claim it was saved as, with its version. */
export function snapshotOf(row: ClaimRow): ClaimSnapshot {
  return {
    id: row.id,
    version: row.version,
    bookingId: row.booking_id,
    kind: row.kind ?? 'stay',
    openedBy: row.opened_by,
    openedById: row.opened_by_id,
    amount: row.amount,
    description: row.description,
    createdAt: row.created_at,
    answer:
      row.answer_text === null || row.answer_by === null || row.answer_at === null
        ? null
        : { text: row.answer_text, by: row.answer_by, at: row.answer_at },
    decision:
      row.decision_outcome === null ||
      row.decision_note === null ||
      row.decision_by === null ||
      row.decision_at === null
        ? null
        : {
            outcome: row.decision_outcome,
            note: row.decision_note,
            by: row.decision_by,
            at: row.decision_at,
            amount: row.decision_amount,
          },
  };
}

/** The claims in the database, read as the aggregates they make and saved at the version they were read at (ADR 74). */
export class PostgresClaims implements IClaimRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('support', SUPPORT_SCHEMA);
  }

  async findById(id: string): Promise<Claim | null> {
    const row = await this.database.get<ClaimRow>('SELECT * FROM claims WHERE id = ?', id);
    return row ? Claim.fromSnapshot(snapshotOf(row)) : null;
  }

  async findUndecidedByBooking(bookingId: string): Promise<Claim | null> {
    const row = await this.database.get<ClaimRow>(
      "SELECT * FROM claims WHERE booking_id = ? AND status <> 'decided' LIMIT 1",
      bookingId,
    );
    return row ? Claim.fromSnapshot(snapshotOf(row)) : null;
  }

  async save(claim: Claim): Promise<IResult<undefined>> {
    const s = claim.toSnapshot();
    const status = claim.status;
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO claims (id, booking_id, kind, opened_by, opened_by_id, amount, description, created_at, status, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
              s.id,
              s.bookingId,
              s.kind ?? 'stay',
              s.openedBy,
              s.openedById,
              s.amount,
              s.description,
              s.createdAt,
              status,
            )
          : await this.database.run(
              `UPDATE claims SET answer_text = ?, answer_by = ?, answer_at = ?,
                 decision_outcome = ?, decision_note = ?, decision_by = ?, decision_at = ?, decision_amount = ?,
                 status = ?, version = ?
               WHERE id = ? AND version = ?`,
              s.answer?.text ?? null,
              s.answer?.by ?? null,
              s.answer?.at ?? null,
              s.decision?.outcome ?? null,
              s.decision?.note ?? null,
              s.decision?.by ?? null,
              s.decision?.at ?? null,
              s.decision?.amount ?? null,
              status,
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Support', 'The claim changed since it was read', { claimId: s.id }),
        );
      }
    } catch (error) {
      // The partial unique index: another claim of the booking is not decided yet.
      if ((error as { code?: string }).code === '23505') return Result.fail(new ClaimAlreadyOpen(s.bookingId));
      throw error;
    }
    return Result.ok(undefined);
  }
}
