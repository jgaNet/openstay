import { PayoutStatusView } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseReadModels';

/** The read side of the pause: whether payouts are paused, since when and why. */
export interface IPayoutPauseQueries {
  status(): Promise<PayoutStatusView>;
}
