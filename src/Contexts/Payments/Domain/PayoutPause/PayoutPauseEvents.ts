import { DomainEvent } from '@Architecture/Domain';

/** An administrator paused every payout (feature 100), for `reason`, at `at` (ISO 8601). The audit log's entry is the policy's, once per pause. */
export class PayoutsPausedEvent extends DomainEvent<{ reason: string; adminId: string; at: string }> {}

/** An administrator resumed the payouts (feature 100), at `at` (ISO 8601). The audit log's entry is the policy's, once per resume. */
export class PayoutsResumedEvent extends DomainEvent<{ adminId: string; at: string }> {}
