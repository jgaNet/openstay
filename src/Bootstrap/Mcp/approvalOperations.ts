import { IResult, Result } from '@Architecture/Domain';
import { Application, ExecutionContext } from '@Architecture/Application';

import { GetApprovalQueryHandler } from '@Contexts/Accounts/Application/Queries/GetApproval/GetApprovalQueryHandler';
import { ApprovalView } from '@Contexts/Accounts/Domain/Approval/ApprovalReadModels';
import { GetApprovalResSchema } from '@Contexts/Accounts/Presentation/API/REST/Routes/approvals.routes.schema';

import { answer, type Answers, type Operation } from './table';

/**
 * The assistant's side of an approval (ADR 119): reading one, at once or once it left the states where the person or the operation
 * is still to act, and what a tool called with one does first. Reading one's own approval needs no scope beyond being signed in.
 */

/** How long `wait_for_approval` waits by default, and at most, in seconds: under a minute, so that a client's call does not time out. */
export const WAIT_DEFAULT_SECONDS = 25;
export const WAIT_MAX_SECONDS = 55;
/** How often an approval is read again while waiting. */
const POLL_MS = 250;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * How many `wait_for_approval` calls of one caller may wait at once (ADR 158): each holds a connection for up to a minute, so a
 * caller past it is answered the approval as it stands, without waiting, and calls again as it would on `pending`.
 */
export const MAX_WAITS_PER_CALLER = 3;
const waiting = new Map<string, number>();

/** Runs `wait` as one of the caller's waits when they have fewer than the cap open; `undefined` when they have as many already. */
export async function asOneOfTheCallersWaits<T>(caller: string, wait: () => Promise<T>): Promise<T | undefined> {
  const open = waiting.get(caller) ?? 0;
  if (open >= MAX_WAITS_PER_CALLER) return undefined;
  waiting.set(caller, open + 1);
  try {
    return await wait();
  } finally {
    const left = (waiting.get(caller) ?? 1) - 1;
    if (left > 0) waiting.set(caller, left);
    else waiting.delete(caller);
  }
}

/** The caller's approval, as `GET /accounts/me/approvals/{id}` answers it; another account's, or none, is not found. */
export function readApproval(
  application: Application,
  context: ExecutionContext,
  approvalId: string,
): Promise<IResult<ApprovalView>> {
  return application.getModule('Accounts').getQuery(GetApprovalQueryHandler).handle({ approvalId }, context);
}

/**
 * Reads the approval again until `settled` says it is, or `seconds` passed: the last read, or the refusal that read answered. The
 * time waited is counted in reads, not read from a clock: it is the call's, not Akoste's now.
 */
export async function approvalOnceSettled(
  application: Application,
  context: ExecutionContext,
  approvalId: string,
  settled: (view: ApprovalView) => boolean,
  seconds: number,
): Promise<IResult<ApprovalView>> {
  const reads = Math.max(1, Math.ceil((seconds * 1000) / POLL_MS));
  let read = await readApproval(application, context, approvalId);
  for (let each = 1; each < reads && read.isSuccess() && !settled(read.data); each++) {
    await sleep(POLL_MS);
    read = await readApproval(application, context, approvalId);
  }
  return read;
}

/** Whether the person or the operation is still to act: pending, or granted and not settled yet. */
export const stillToAct = (view: ApprovalView): boolean => view.status === 'pending' || view.status === 'granted';

const APPROVAL_ID = { approvalId: { type: 'string', description: 'The approval’s id, from request_approval' } };

export const approvalOperations: Operation[] = [
  {
    name: 'GetApproval',
    kind: 'query',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    // The approval is the administrator's own while they act as an account, as it was asked (ADR 158).
    asAdministrator: true,
    input: { type: 'object', required: ['approvalId'], properties: APPROVAL_ID },
    output: answer(GetApprovalResSchema as unknown as Answers),
    async run(input, context, application) {
      return readApproval(application, context, String(input.approvalId));
    },
  },
  {
    // A read of the transport's, over the same query: the call is held while the approval is pending or granted (ADR 119).
    name: 'WaitForApproval',
    kind: 'query',
    context: 'Accounts',
    anonymous: false,
    idempotent: true,
    asAdministrator: true,
    input: {
      type: 'object',
      required: ['approvalId'],
      properties: {
        ...APPROVAL_ID,
        timeoutSeconds: {
          type: 'number',
          description: `How long to wait, in seconds: ${WAIT_DEFAULT_SECONDS} by default, ${WAIT_MAX_SECONDS} at most`,
        },
      },
    },
    output: answer(GetApprovalResSchema as unknown as Answers),
    async run(input, context, application) {
      const asked = typeof input.timeoutSeconds === 'number' ? input.timeoutSeconds : WAIT_DEFAULT_SECONDS;
      const seconds = Math.min(WAIT_MAX_SECONDS, Math.max(0, asked));
      const approvalId = String(input.approvalId);
      const caller = context.auth.subjectId ?? '';
      const read =
        (await asOneOfTheCallersWaits(caller, () =>
          approvalOnceSettled(application, context, approvalId, view => !stillToAct(view), seconds),
        )) ?? (await readApproval(application, context, approvalId));
      return read.isFailure() ? read : Result.ok(read.data);
    },
  },
];

/**
 * What a tool called with an approval answers before its command is published (ADR 119): the approval read first; one whose
 * operation is running is waited for; one executed for this operation on the thing the call names answers what the tool answers
 * after running, from the result it keeps, and the command is not run again. `undefined` otherwise — pending, failed, refused, expired, not the caller's, granted and never run —
 * and the tool runs as it always did, where the command decides.
 */
export async function answerOfExecuted(
  operation: Operation,
  input: Record<string, unknown>,
  context: ExecutionContext,
  application: Application,
): Promise<IResult<unknown> | undefined> {
  if (!operation.answer || typeof input.approvalId !== 'string') return undefined;
  const read = await approvalOnceSettled(
    application,
    context,
    input.approvalId,
    view => !view.executing,
    WAIT_MAX_SECONDS,
  );
  if (read.isFailure() || read.data.status !== 'executed' || read.data.operation !== operation.name) return undefined;
  // The call names the thing the approval was granted on (its listing, booking, quote, proposal or report, or an audience's kind
  // inside the audience it carries): another thing runs as it always did, and the command refuses the approval for it.
  const named = Object.values(input).flatMap(value =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.values(value) : [value],
  );
  if (!named.includes(read.data.intentionId)) return undefined;
  return operation.answer(input, read.data.result, context, application);
}
