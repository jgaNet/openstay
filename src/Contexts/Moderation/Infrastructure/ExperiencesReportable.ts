import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceFacts, IReportableExperiences } from '@Contexts/Moderation/Application/Ports/IReportableExperiences';

/**
 * Answers Moderation's IReportableExperiences from Experiences' read model (its status, whether moderation suspended it, who drafted
 * it and for which organisation) and from Accounts' read model (whether the account owns or is a member of that organisation).
 * Moderation owns the questions; both contexts keep their own facts, and this is where they are read for Moderation (ADR 65, the
 * experience-catalog storm).
 */
export class ExperiencesReportable implements IReportableExperiences {
  constructor(
    private readonly experiences: IExperienceQueries,
    private readonly organisations: IOrganisationQueries,
  ) {}

  async findExperience(experienceId: string, accountId: string): Promise<ExperienceFacts | null> {
    const experience = await this.experiences.findView(experienceId);
    if (!experience) return null;

    let isOrganiser = experience.organisationId === null && experience.accountId === accountId;
    if (experience.organisationId !== null) {
      const organisation = await this.organisations.findRecord(experience.organisationId);
      isOrganiser =
        organisation !== null &&
        (organisation.ownerId === accountId ||
          (await this.organisations.findPermission(experience.organisationId, accountId)) !== null);
    }
    return {
      isShown: experience.status === 'published' && experience.suspendedAt === null,
      isOrganiser,
      ownerId: experience.accountId,
    };
  }
}
