import { PushKeyView } from '@Contexts/Notifications/Domain/PushSubscription/ReadModels';

/** The key the push channel signs with, as a browser asks for it before it subscribes (ADR 128). */
export interface IPushKeyQueries {
  pushKey(): Promise<PushKeyView>;
}
