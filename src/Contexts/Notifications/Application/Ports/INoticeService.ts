import { Notice } from '@Contexts/Notifications/Domain/Delivery/Notice';

/**
 * The outside notification service, as the sender needs it: whether it accepted a notice in this attempt. Accepted is a 2xx answer
 * within two seconds; any other answer, or no answer in time, is not accepted, and the notice is sent again (ADR 11).
 */
export interface INoticeService {
  send(notice: Notice): Promise<boolean>;
}
