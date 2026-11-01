import { Notice } from '@Contexts/Notifications/Domain/Delivery/Delivery';

/**
 * The outside notification service (storm notify-the-host): it decides whether a notice is accepted.
 * `true` when it answered 2xx; `false` when it refused, failed or did not answer in time. Never throws.
 */
export interface INoticeService {
  deliver(notice: Notice): Promise<boolean>;
}
