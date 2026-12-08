import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';

/**
 * The push channel (ADR 128): tells a notice to the devices its recipient subscribed, on the lock screen and in the installed site.
 * It pushes the kinds a person acts on at once (a new message, a booking requested, confirmed or cancelled) and ignores the others,
 * which stay email only. It answers the ids of the subscriptions whose device the push service said no longer answers; a device that
 * did not answer this time is not retried, since the email carries the notice anyway.
 */
export interface INoticePush {
  push(notice: NoticeToSend): Promise<{ expired: string[] }>;
}
