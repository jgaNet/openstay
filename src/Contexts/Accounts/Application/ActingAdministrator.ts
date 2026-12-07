import { ExecutionContext } from '@Architecture/Application';

/**
 * The administrator a command or a query about acting as an account is asked by (ADR 125): the one acting as the subject, when the
 * call is made with a session's token, and the subject otherwise. An acting session is the administrator's, whichever token they
 * use to start, read or end it; every other rule decides as for the subject, and sees nothing else.
 */
export function actingAdministratorOf({ auth }: ExecutionContext): string | undefined {
  return auth.actingAdministratorId || auth.subjectId || undefined;
}
