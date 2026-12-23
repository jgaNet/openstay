import { Beneficiary } from '@Contexts/Activations/Domain/FeatureActivation/Beneficiary';

/**
 * Who a reservation may name, and whom an account answers for: Accounts' business, asked in Activations' words (the
 * feature-reservations storm). The answers come from an adapter over Accounts' read model.
 */
export interface IBeneficiaries {
  /** Whether Accounts knows the organisation, or the account, of that id. */
  exists(beneficiary: Beneficiary): Promise<boolean>;
  /** What an account benefits as: itself, and each organisation it owns or manages (not one it only views). */
  of(accountId: string): Promise<Beneficiary[]>;
}
