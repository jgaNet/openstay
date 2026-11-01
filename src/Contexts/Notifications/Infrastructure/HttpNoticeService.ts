import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { Notice } from '@Contexts/Notifications/Domain/Delivery/Notice';

/** How long the service has to answer a notice, in milliseconds: no answer in time is not accepted (ADR 11). */
const ANSWER_TIMEOUT_MS = 2_000;

/**
 * The outside notification service over HTTP: `POST {NOTIFY_URL}` with the notice as JSON. Accepted is a 2xx answer; a refusal, an
 * error or no answer within two seconds is not, and the sender sends the notice again later (ADR 11).
 */
export class HttpNoticeService implements INoticeService {
  constructor(private url: string) {}

  async send(notice: Notice): Promise<boolean> {
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: notice.id, kind: notice.kind, hostId: notice.hostId, bookingId: notice.bookingId }),
        signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
      });
      await response.body?.cancel();
      return response.status >= 200 && response.status < 300;
    } catch {
      return false;
    }
  }
}
