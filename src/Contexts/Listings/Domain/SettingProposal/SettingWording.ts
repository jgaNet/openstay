import { IResult, Result } from '@Architecture/Domain';

import { InvalidSettingWording } from './SettingProposalExceptions';

/**
 * How a wording reads, whoever wrote it (ADR 124): lower case, without accents, spaces, hyphens, apostrophes or dots. Two
 * proposals with the same key are one proposal, and a wording whose key is a listed setting's label is that setting.
 */
export function settingKeyOf(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s\-_'’.]+/g, '');
}

/** The words a host proposes a setting in, in their own language: 1 to 40 characters, trimmed, not only spaces. */
export class SettingWording {
  private constructor(
    readonly text: string,
    readonly key: string,
  ) {}

  static from(raw: unknown): IResult<SettingWording> {
    if (typeof raw !== 'string') return Result.fail(new InvalidSettingWording(raw));
    const text = raw.trim().replace(/\s+/g, ' ');
    const key = settingKeyOf(text);
    if (text.length < 1 || text.length > 40 || key.length === 0) return Result.fail(new InvalidSettingWording(raw));
    return Result.ok(new SettingWording(text, key));
  }
}
