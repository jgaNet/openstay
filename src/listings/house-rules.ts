import { isRecord, Problem } from './listing-description';

/**
 * What a host allows and when guests come and go. `checkInFrom` and `checkOutBefore` are times written `HH:MM`, from
 * `00:00` to `23:59`. Until a host declares them: nothing is allowed, guests arrive from 15:00 and leave before 11:00.
 */
export interface HouseRules {
  readonly pets: boolean;
  readonly smoking: boolean;
  readonly events: boolean;
  readonly checkInFrom: string;
  readonly checkOutBefore: string;
}

export const DEFAULT_HOUSE_RULES: HouseRules = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};

const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Reads the house rules from a request body. All five fields are required, since the request replaces them. A field of
 * the wrong JSON type is a 400; a time that is not `HH:MM` from `00:00` to `23:59` is a 422.
 */
export function describeHouseRules(body: unknown): HouseRules | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { pets, smoking, events, checkInFrom, checkOutBefore } = body;
  if (
    typeof pets !== 'boolean' ||
    typeof smoking !== 'boolean' ||
    typeof events !== 'boolean' ||
    typeof checkInFrom !== 'string' ||
    typeof checkOutBefore !== 'string'
  ) {
    return {
      status: 400,
      error: 'pets, smoking and events must be booleans, and checkInFrom and checkOutBefore must be strings',
    };
  }
  if (!CLOCK_TIME.test(checkInFrom) || !CLOCK_TIME.test(checkOutBefore)) {
    return { status: 422, error: 'checkInFrom and checkOutBefore must be times written HH:MM, from 00:00 to 23:59' };
  }
  return { pets, smoking, events, checkInFrom, checkOutBefore };
}
