import { Exception } from '@Architecture/Domain';

/**
 * What a browser handed over is not a push subscription Port Ouvert can write to: its endpoint is not an https address, or one of its
 * keys is missing or is not base64url. The page asks the browser again (ADR 129).
 */
export class InvalidPushSubscription extends Exception {
  constructor(reason: string) {
    super({ service: 'Notifications', type: 'InvalidPushSubscription', message: `Not a push subscription: ${reason}` });
  }
}

/** Only the account a device was subscribed for ends its subscription. */
export class NotYourPushSubscription extends Exception {
  constructor() {
    super({
      service: 'Notifications',
      type: 'NotYourPushSubscription',
      message: 'Only the account this device was subscribed for ends its subscription',
    });
  }
}
