import { NoticeBody } from '@Contexts/Notifications/Domain/Delivery/Delivery';

/** The outside notification service. It answers whether it accepted the notice; refusing and silence are both "no". */
export interface INoticeService {
  send(body: NoticeBody): Promise<boolean>;
}
