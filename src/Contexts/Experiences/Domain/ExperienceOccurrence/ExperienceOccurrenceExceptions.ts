import { Exception } from '@Architecture/Domain';

/** An occurrence's start and end are local date-times of the place, `YYYY-MM-DDTHH:MM`, of days that exist. */
export class InvalidOccurrenceTime extends Exception {
  constructor(given: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidOccurrenceTime',
      message: 'An occurrence starts and ends at a local date and time of its place, YYYY-MM-DDTHH:MM',
      context: { given },
    });
  }
}

/** An occurrence ends after it starts (the experience-catalog storm). */
export class EndBeforeStart extends Exception {
  constructor(start: string, end: string) {
    super({
      service: 'Experiences',
      type: 'EndBeforeStart',
      message: 'An occurrence ends after it starts',
      context: { start, end },
    });
  }
}

/** An occurrence is scheduled from now on: its first start is not past. */
export class OccurrenceInPast extends Exception {
  constructor(start: string) {
    super({
      service: 'Experiences',
      type: 'OccurrenceInPast',
      message: 'An occurrence is scheduled to start from now on, not in the past',
      context: { start },
    });
  }
}

/** The capacity an organiser declares for an occurrence is a whole number from 1 to 100,000, or none. */
export class InvalidCapacity extends Exception {
  constructor(capacity: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidCapacity',
      message: 'The capacity is a whole number from 1 to 100000, or none',
      context: { capacity },
    });
  }
}

/** A weekly schedule is repeated until a day `YYYY-MM-DD` of the place, on or after the day of its first start. */
export class InvalidRepeatUntil extends Exception {
  constructor(repeatWeeklyUntil: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidRepeatUntil',
      message: 'repeatWeeklyUntil is a day YYYY-MM-DD on or after the day of the first start',
      context: { repeatWeeklyUntil },
    });
  }
}

/** No occurrence starts more than six months (183 days) after now (the experience-catalog storm). */
export class ScheduleTooFar extends Exception {
  constructor(start: string) {
    super({
      service: 'Experiences',
      type: 'ScheduleTooFar',
      message: 'An occurrence starts at most six months (183 days) from now',
      context: { start },
    });
  }
}

/** One schedule creates at most 27 occurrences. */
export class TooManyOccurrences extends Exception {
  constructor(max: number) {
    super({
      service: 'Experiences',
      type: 'TooManyOccurrences',
      message: `A schedule creates at most ${max} occurrences at once`,
      context: { max },
    });
  }
}

/** An occurrence already cancelled is not cancelled again. */
export class OccurrenceAlreadyCancelled extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'OccurrenceAlreadyCancelled',
      message: 'The occurrence is already cancelled',
      context: {},
    });
  }
}

/** An occurrence already over is not cancelled (the experience-catalog storm). */
export class OccurrenceOver extends Exception {
  constructor(endsAt: string) {
    super({
      service: 'Experiences',
      type: 'OccurrenceOver',
      message: 'An occurrence already over cannot be cancelled',
      context: { endsAt },
    });
  }
}
