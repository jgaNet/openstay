import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { bindingOfSnapshot, digestOfExperience } from '@Contexts/Experiences/Domain/Experience/ExperienceDigest';

/** The experience of this id, or the refusal that there is none. */
export async function experienceOf(
  experiences: IExperienceRepository,
  experienceId: string,
): Promise<IResult<Experience>> {
  const experience = await experiences.findById(experienceId);
  return experience
    ? Result.ok(experience)
    : Result.fail(new NotFoundException('Experiences', 'Experience not found', { experienceId }));
}

/**
 * The digest of the experience of this id as it is kept now (ADR 100), what an approval of an operation on it is held to; none when
 * there is no such experience, which no approval matches.
 */
export async function digestNow(experiences: IExperienceRepository, experienceId: string): Promise<string> {
  const experience = await experiences.findById(experienceId);
  return experience ? digestOfExperience(bindingOfSnapshot(experience.toSnapshot())) : '';
}
