import { CardCheckView } from '@Contexts/Payments/Domain/CardCheck/CardCheckReadModels';

/** The travellers' card checks the read side answers with; `null` when the account never started one (the free-hosting storm). */
export interface ICardCheckQueries {
  findByAccount(accountId: string): Promise<CardCheckView | null>;
}
