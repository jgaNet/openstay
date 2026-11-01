import { NoticeKind } from '@Contexts/Notifications/Domain/Notice/DTOs';

/** What the outside service receives: the notice's own id, which it recognises a repeat by, and what the notice says. */
export interface NoticeToSend {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

/**
 * The outside notification service, which may refuse a notice or fall silent. `send` answers true only when the service
 * accepted it with a 2xx within its time; anything else is false, and the notice is offered again.
 */
export interface INoticeService {
  send(notice: NoticeToSend): Promise<boolean>;
}
