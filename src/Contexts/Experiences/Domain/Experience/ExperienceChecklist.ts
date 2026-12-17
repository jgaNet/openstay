import { Exception } from '@Architecture/Domain';

import {
  ExperienceAccessMissing,
  ExperienceDescriptionMissing,
  ExperienceLocationMissing,
  ExperiencePriceMissing,
} from './ExperienceExceptions';

/**
 * The steps of an experience's checklist (the experience-catalog storm), in the order publishing checks them: described, placed, its
 * access mode set and priced are required, each refused by its own name while it is not done; a photo, a schedule (occurrences or
 * opening hours) or best times, and a translation are recommended, never a reason to refuse.
 */
export const CHECKLIST_STEPS = [
  'description',
  'location',
  'access',
  'price',
  'photos',
  'schedule',
  'translations',
] as const;

export type ChecklistStep = (typeof CHECKLIST_STEPS)[number];

/** Whether each step of the checklist is done. */
export type ChecklistFacts = Record<ChecklistStep, boolean>;

/** The steps publishing requires. */
export type RequiredStep = 'description' | 'location' | 'access' | 'price';

/** The required steps, in the order publishing refuses them, each with the refusal it is while it is not done. */
const REQUIRED: readonly { step: RequiredStep; missing: () => Exception }[] = [
  { step: 'description', missing: () => new ExperienceDescriptionMissing() },
  { step: 'location', missing: () => new ExperienceLocationMissing() },
  { step: 'access', missing: () => new ExperienceAccessMissing() },
  { step: 'price', missing: () => new ExperiencePriceMissing() },
];

export function isRequired(step: ChecklistStep): boolean {
  return REQUIRED.some(each => each.step === step);
}

/** The refusals publishing would answer for the required steps not done, in the order it checks them; none once they are all done. */
export function publishBlockers(facts: Pick<ChecklistFacts, RequiredStep>): Exception[] {
  return REQUIRED.filter(each => !facts[each.step]).map(each => each.missing());
}
