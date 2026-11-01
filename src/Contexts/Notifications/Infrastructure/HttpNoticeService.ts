import { Notice } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';

/** The outside service over HTTP: `POST {url}` with the notice as JSON; accepted on a 2xx within the timeout. */
export class HttpNoticeService implements INoticeService {
  constructor(
    private readonly url: string,
    private readonly timeoutMs = 2000,
  ) {}

  async deliver(notice: Notice): Promise<boolean> {
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: notice.id, kind: notice.kind, hostId: notice.hostId, bookingId: notice.bookingId }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      await response.body?.cancel().catch(() => undefined);
      return response.status >= 200 && response.status < 300;
    } catch {
      return false;
    }
  }
}
