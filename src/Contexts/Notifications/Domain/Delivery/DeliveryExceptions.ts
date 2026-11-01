import { Exception } from '@Architecture/Domain';

export class NoticeAlreadyAccepted extends Exception {
  constructor() {
    super({
      service: 'Notifications',
      type: 'NoticeAlreadyAccepted',
      message: 'The outside service already accepted this notice, so it is not sent again',
    });
  }
}
