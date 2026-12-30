import { Exception } from '@Architecture/Domain';

const refusal = (type: string, message: string, context: Record<string, unknown> = {}) => ({
  service: 'Trips',
  type,
  message,
  context,
});

/**
 * A guide is a language, a title, 1 to 20 steps and 1 to 30 sources, each step citing only the guide's sources, 80,000 characters in
 * all (ADR 238); the reason says which part is not.
 */
export class InvalidGuide extends Exception {
  constructor(reason: string) {
    super(refusal('InvalidGuide', `A guide is a language, a title, its steps and its sources: ${reason}`, { reason }));
  }
}

/** The guide was saved by someone else since the version the writer read: read it again before saving over it. */
export class GuideChanged extends Exception {
  constructor(expected: number, current: number) {
    super(
      refusal('GuideChanged', `The guide is at version ${current}, not ${expected}: read it again before saving it`, {
        expected,
        current,
      }),
    );
  }
}
