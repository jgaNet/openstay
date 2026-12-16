import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { DescribeExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandEvent';
import { DescribeExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandHandler';
import { DraftExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandEvent';
import { DraftExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandHandler';
import { LocateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandEvent';
import { LocateExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandHandler';
import { PublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandEvent';
import { PublishExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandHandler';
import { SetExperienceAccessCommandEvent } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandEvent';
import { SetExperienceAccessCommandHandler } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { GetExperienceQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperience/GetExperienceQueryHandler';
import { GetMyExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetMyExperiences/GetMyExperiencesQueryHandler';
import { SearchExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/SearchExperiences/SearchExperiencesQueryHandler';
import { PostgresExperienceQueries } from '@Contexts/Experiences/Infrastructure/PostgresExperienceQueries';
import { PostgresExperiences } from '@Contexts/Experiences/Infrastructure/PostgresExperiences';

/**
 * Experiences (ADR 154, ADR 155, the experience-catalog storm), wired to the database: what can be done somewhere, drafted, described,
 * placed, given an access mode and published by its organiser, and found near a place by anyone. `organisers` answers, from Accounts,
 * what an account is to an organisation and whether it accepted the terms in force (ExperienceOrganisers); `clock` is Akoste's one now.
 * Translations, prices, photos, schedules, moderation and the reactions to other contexts come with the next slices of the storm.
 */
export function experiencesWiring(database: PostgresDatabase, organisers: IExperienceOrganisers, clock: Clock) {
  const experiences = new PostgresExperiences(database);
  const queries = new PostgresExperienceQueries(database);

  const module = new Module({
    name: 'Experiences',
    commands: [
      {
        event: DraftExperienceCommandEvent,
        handlers: [new DraftExperienceCommandHandler(experiences, organisers, clock)],
      },
      {
        event: DescribeExperienceCommandEvent,
        handlers: [new DescribeExperienceCommandHandler(experiences, organisers, clock)],
      },
      {
        event: LocateExperienceCommandEvent,
        handlers: [new LocateExperienceCommandHandler(experiences, organisers, clock)],
      },
      {
        event: SetExperienceAccessCommandEvent,
        handlers: [new SetExperienceAccessCommandHandler(experiences, organisers, clock)],
      },
      {
        event: PublishExperienceCommandEvent,
        handlers: [new PublishExperienceCommandHandler(experiences, organisers, clock)],
      },
    ],
    queries: [
      new GetExperienceQueryHandler(queries, organisers),
      new SearchExperiencesQueryHandler(queries),
      new GetMyExperiencesQueryHandler(queries, organisers),
    ],
  });

  return { module };
}
