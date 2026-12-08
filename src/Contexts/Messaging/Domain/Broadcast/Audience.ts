import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidAudience } from './BroadcastExceptions';

export const AUDIENCE_KINDS = ['accounts', 'hosts', 'travellers', 'everyone'] as const;
export type AudienceKind = (typeof AUDIENCE_KINDS)[number];

type AudienceValue = { kind: AudienceKind; accountIds: string[] };

/**
 * Whom an administrator writes to (ADR 132): chosen accounts, by id (1 to 500, each once), every host, every traveller or everyone.
 * A group names no id: it is read when the message is sent.
 */
export class Audience extends ValueObject<AudienceValue> {
  static readonly MAX_ACCOUNTS = 500;

  static create(raw: { kind: unknown; accountIds?: unknown }): IResult<Audience> {
    const kind = raw.kind;
    if (typeof kind !== 'string' || !(AUDIENCE_KINDS as readonly string[]).includes(kind))
      return Result.fail(new InvalidAudience('kind'));
    const ids = raw.accountIds ?? [];
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id.trim()))
      return Result.fail(new InvalidAudience('accountIds'));
    const unique = [...new Set(ids as string[])];
    if (kind !== 'accounts') {
      if (unique.length) return Result.fail(new InvalidAudience('a group names no account'));
      return Result.ok(new Audience({ kind: kind as AudienceKind, accountIds: [] }));
    }
    if (unique.length < 1 || unique.length > Audience.MAX_ACCOUNTS)
      return Result.fail(new InvalidAudience('1 to 500 accounts'));
    return Result.ok(new Audience({ kind: 'accounts', accountIds: unique }));
  }

  get kind(): AudienceKind {
    return this.value.kind;
  }

  get accountIds(): string[] {
    return [...this.value.accountIds];
  }

  protected equalsValue(a: AudienceValue, b: AudienceValue): boolean {
    return a.kind === b.kind && a.accountIds.join(',') === b.accountIds.join(',');
  }
}
