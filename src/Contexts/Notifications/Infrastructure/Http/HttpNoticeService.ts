import { INoticeService } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { NoticeBody } from '@Contexts/Notifications/Domain/Delivery/Delivery';

/** The outside service over HTTP: `POST {url}` with the notice as JSON; accepted when it answers 2xx within the time. */
export class HttpNoticeService implements INoticeService {
  constructor(
    private readonly url: string,
    private readonly timeoutMs: number = 2000,
  ) {}

  async send(body: NoticeBody): Promise<boolean> {
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      await response.arrayBuffer().catch(() => undefined);
      return response.status >= 200 && response.status < 300;
    } catch {
      return false;
    }
  }
}
