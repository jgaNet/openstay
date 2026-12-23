import { PostgresDatabase } from './PostgresDatabase';
import { PostgresUnitOfWork } from './PostgresUnitOfWork';

/**
 * Two write transactions that a rule needs one after the other (ADR 217), for the tests that hold the locks on resources: `first`
 * runs in a transaction left open; `second` starts in another and must not end while the first is open; the first commits, and the
 * second ends, having read what the first wrote. Answers whether the second waited, and what it answered.
 */
export async function oneAfterTheOther<T>(
  database: PostgresDatabase,
  first: () => Promise<unknown>,
  second: () => Promise<T>,
  { waitMs = 150 }: { waitMs?: number } = {},
): Promise<{ waited: boolean; answer: T }> {
  const held = new PostgresUnitOfWork(database);
  await held.beginTransaction();
  try {
    await held.within(first);
  } catch (error) {
    await held.rollbackTransaction();
    throw error;
  }

  let ended = false;
  const after = inTransaction(database, second).finally(() => (ended = true));
  await new Promise(resolve => setTimeout(resolve, waitMs));
  const waited = !ended;
  await held.commitTransaction();
  return { waited, answer: await after };
}

/** Runs `work` in a transaction of its own and commits it; rolls it back, and throws again, when it throws. */
export async function inTransaction<T>(database: PostgresDatabase, work: () => Promise<T>): Promise<T> {
  const unitOfWork = new PostgresUnitOfWork(database);
  await unitOfWork.beginTransaction();
  try {
    const answer = await unitOfWork.within(work);
    await unitOfWork.commitTransaction();
    return answer;
  } catch (error) {
    await unitOfWork.rollbackTransaction();
    throw error;
  }
}
