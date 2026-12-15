import { Exception } from '@Architecture/Domain';

/** The notice named is not one owed to the account that reads: an account marks only its own notifications. */
export class NotificationNotFound extends Exception {
  constructor(noticeId: string) {
    super({
      service: 'Notifications',
      type: 'NotificationNotFound',
      message: 'No notification of this account has this id',
      context: { noticeId },
    });
  }
}
