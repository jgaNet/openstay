import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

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
