import { PayoutSchedule, Weekday } from '@Contexts/Payments/Domain/PayoutAccount/PayoutSchedule';

/** When a host is paid, as their screen shows it: `daily`, or `weekly` on a weekday; the weekday is null for a daily schedule. */
export interface PayoutScheduleReadModel {
  schedule: PayoutSchedule;
  weekday: Weekday | null;
}
