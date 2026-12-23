import { IResult, Result } from '@Architecture/Domain';

import { InvalidBeneficiary } from './FeatureActivationExceptions';

/** Who a reservation names: an organisation, or an account with no organisation of its own (an independent host, an organiser). */
export type BeneficiaryKind = 'organisation' | 'account';

/**
 * An organisation or an account a reservation names (ADR 223): what it owns (its listings, its experiences) has the feature, whoever
 * uses it. It is known by its kind and its id, written `organisation:<id>` or `account:<id>` where one string says it (a path).
 */
export interface Beneficiary {
  kind: BeneficiaryKind;
  id: string;
}

const KINDS: readonly string[] = ['organisation', 'account'];

/** A beneficiary from what a client sent: `{ kind, id }`, its kind one of the two, its id a text of 1 to 100 characters. */
export function beneficiaryOf(raw: unknown): IResult<Beneficiary> {
  const { kind, id } = (raw ?? {}) as { kind?: unknown; id?: unknown };
  if (typeof kind !== 'string' || !KINDS.includes(kind) || typeof id !== 'string') {
    return Result.fail(new InvalidBeneficiary(raw));
  }
  const trimmed = id.trim();
  if (trimmed.length < 1 || trimmed.length > 100) return Result.fail(new InvalidBeneficiary(raw));
  return Result.ok({ kind: kind as BeneficiaryKind, id: trimmed });
}

/** A beneficiary from the one string a path says it in, `organisation:<id>` or `account:<id>`. */
export function beneficiaryFromKey(key: string): IResult<Beneficiary> {
  const at = key.indexOf(':');
  if (at < 0) return Result.fail(new InvalidBeneficiary(key));
  return beneficiaryOf({ kind: key.slice(0, at), id: key.slice(at + 1) });
}

/** The one string a beneficiary is written in: `<kind>:<id>`. */
export function keyOf(beneficiary: Beneficiary): string {
  return `${beneficiary.kind}:${beneficiary.id}`;
}

/** Whether two beneficiaries are the same one. */
export function sameBeneficiary(a: Beneficiary, b: Beneficiary): boolean {
  return a.kind === b.kind && a.id === b.id;
}
