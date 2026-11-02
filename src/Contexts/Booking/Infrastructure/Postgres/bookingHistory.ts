import type { Statements } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  BookingStep,
  HistoryStatus,
  storedStateHistory,
  StoredState,
} from '@Contexts/Booking/Domain/Booking/BookingHistory';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';

/** The columns of a booking's row that its history is read from. */
export interface HistoryRow {
  id: string;
  status: string;
  created_at: string;
  expires_at: string | null;
  traveller_id: string;
  host_id: string;
  cancelled_by: string | null;
  cancelled_at: string | null;
}

/** A row of `booking_history`, as stored. */
interface StepRow {
  status: string;
  made_by: string | null;
  made_at: string;
}

/**
 * The steps of a booking's history, oldest first, from the connection given: the rows of `booking_history` when the
 * booking has any, and otherwise the one state its row records (a booking made before the history was kept;
 * docs/adr/0009-the-booking-history-and-contact-details.md).
 */
export async function stepsOf(connection: Statements, row: HistoryRow): Promise<BookingStep[]> {
  const rows = await connection.all<StepRow>(
    'SELECT status, made_by, made_at FROM booking_history WHERE booking_id = ? ORDER BY seq',
    row.id,
  );
  if (rows.length === 0) return storedStateHistory(storedStateOf(row));

  return rows.map(step => ({
    status: step.status as HistoryStatus,
    by: step.made_by,
    at: new Date(step.made_at),
  }));
}

/** Appends the steps of a booking's history at their positions; a step already stored is left as it is. */
export async function insertSteps(
  connection: Statements,
  bookingId: string,
  steps: { status: string; by: string | null; at: string }[],
): Promise<void> {
  for (const [index, step] of steps.entries()) {
    await connection.run(
      'INSERT INTO booking_history (booking_id, seq, status, made_by, made_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
      bookingId,
      index + 1,
      step.status,
      step.by,
      step.at,
    );
  }
}

function storedStateOf(row: HistoryRow): StoredState {
  return {
    status: row.status as BookingStatus,
    createdAt: new Date(row.created_at),
    expiresAt: row.expires_at ? new Date(row.expires_at) : undefined,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    cancelledBy: (row.cancelled_by ?? undefined) as CancelledBy | undefined,
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : undefined,
  };
}
