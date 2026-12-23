import { NoticeBody } from '@Contexts/Notifications/Domain/Notice/DTOs';

/** What the outside service receives: the notice's own id, which it recognises a repeat by, and what the notice says. */
export type NoticeToSend = { id: string } & NoticeBody;

/**
 * What the service answered an offer: accepted, or not, with why — the server's own words (an SMTP reply such as
 * `535 5.7.1 Authentication failed`, an HTTP status, a timeout), every email address in them masked, so that an operator reads in
 * the log why the notices stay owed without the log naming anyone.
 */
export type NoticeOffered = { accepted: true } | { accepted: false; why: string };

/**
 * The outside notification service, which may refuse a notice or fall silent. `send` answers accepted only when the service
 * accepted it within its time; anything else is not accepted, with why, and the notice is offered again.
 */
export interface INoticeService {
  send(notice: NoticeToSend): Promise<NoticeOffered>;
}

/** Why an offer was not accepted, from what was thrown or answered: one line, its email addresses masked, at most 300 characters. */
export function whyRefused(reason: unknown): string {
  // nodemailer's error carries the server's reply, its code first, in `response`; any other error says itself in its message.
  const response = (reason as { response?: unknown } | null)?.response;
  const said =
    typeof response === 'string' && response ? response : reason instanceof Error ? reason.message : String(reason);
  return (
    said
      .replace(/[^\s<>"'(),;:@]+@[^\s<>"'(),;:]+/g, '***@***')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300) || 'no reason given'
  );
}
