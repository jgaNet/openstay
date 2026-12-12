import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidHostPageName } from './HostPageExceptions';

const PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
/** The names a page cannot take: `mine` is the address of the caller's own pages (GET /host-pages/mine). */
const RESERVED = new Set(['mine']);

/**
 * The name a page is read under, at /h/{name} on the site: 3 to 40 characters, lower-case letters a to z, digits and hyphens,
 * neither starting nor ending with a hyphen (the direct-channel storm). It is decided here from the string a request sent, never
 * by the body's schema (API-BODY-SHAPE). Whether another page has it is the collection's to answer.
 */
export class HostPageName extends ValueObject<string> {
  static readonly MIN_LENGTH = 3;
  static readonly MAX_LENGTH = 40;

  static create(raw: unknown): IResult<HostPageName> {
    if (
      typeof raw !== 'string' ||
      raw.length < HostPageName.MIN_LENGTH ||
      raw.length > HostPageName.MAX_LENGTH ||
      !PATTERN.test(raw) ||
      RESERVED.has(raw)
    ) {
      return Result.fail(new InvalidHostPageName(raw));
    }
    return Result.ok(new HostPageName(raw));
  }
}
