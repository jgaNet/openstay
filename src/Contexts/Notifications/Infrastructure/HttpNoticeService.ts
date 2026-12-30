import { emailed } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import {
  INoticeService,
  NoticeOffered,
  NoticeToSend,
  whyRefused,
} from '@Contexts/Notifications/Application/Ports/INoticeService';

/**
 * The outside service over HTTP: `POST {url}` with the notice as JSON, its id and the fields its kind says (a booking notice's
 * host and booking, a cancellation notice's traveller and booking, a message notice's account and conversation, an email verification's account, email and code, a calendar conflict's host, booking, listing, calendar, event and nights). A notice counts as accepted only with a 2xx that arrives
 * within `timeoutMs`; a refusal, a silence, or a service that cannot be reached counts as not accepted.
 */
export class HttpNoticeService implements INoticeService {
  constructor(
    private readonly url: string,
    private readonly timeoutMs = 2000,
  ) {}

  async send(notice: NoticeToSend): Promise<NoticeOffered> {
    // A kind told in the inbox and on the devices only is accepted without being sent (ADR 241).
    if (!emailed(notice)) return { accepted: true };
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(notice),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const accepted = response.status >= 200 && response.status < 300;
      await response.body?.cancel().catch(() => undefined);
      return accepted ? { accepted: true } : { accepted: false, why: `HTTP ${response.status}` };
    } catch (failure) {
      return { accepted: false, why: whyRefused(failure) };
    }
  }
}
