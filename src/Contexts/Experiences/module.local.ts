import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { CancelOccurrenceCommandEvent } from '@Contexts/Experiences/Application/Commands/CancelOccurrence/CancelOccurrenceCommandEvent';
import { CancelOccurrenceCommandHandler } from '@Contexts/Experiences/Application/Commands/CancelOccurrence/CancelOccurrenceCommandHandler';
import { DescribeExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandEvent';
import { DescribeExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandHandler';
import { DraftExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandEvent';
import { DraftExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandHandler';
import { LocateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandEvent';
import { LocateExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandHandler';
import { PublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandEvent';
import { PublishExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandHandler';
import { ScheduleOccurrencesCommandEvent } from '@Contexts/Experiences/Application/Commands/ScheduleOccurrences/ScheduleOccurrencesCommandEvent';
import { ScheduleOccurrencesCommandHandler } from '@Contexts/Experiences/Application/Commands/ScheduleOccurrences/ScheduleOccurrencesCommandHandler';
import { SetBestTimesCommandEvent } from '@Contexts/Experiences/Application/Commands/SetBestTimes/SetBestTimesCommandEvent';
import { SetBestTimesCommandHandler } from '@Contexts/Experiences/Application/Commands/SetBestTimes/SetBestTimesCommandHandler';
import { SetExperienceAccessCommandEvent } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandEvent';
import { SetExperienceAccessCommandHandler } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandHandler';
import { SetOpeningHoursCommandEvent } from '@Contexts/Experiences/Application/Commands/SetOpeningHours/SetOpeningHoursCommandEvent';
import { SetOpeningHoursCommandHandler } from '@Contexts/Experiences/Application/Commands/SetOpeningHours/SetOpeningHoursCommandHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { GetExperienceQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperience/GetExperienceQueryHandler';
import { GetExperienceOccurrencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperienceOccurrences/GetExperienceOccurrencesQueryHandler';
import { GetMyExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetMyExperiences/GetMyExperiencesQueryHandler';
import { SearchExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/SearchExperiences/SearchExperiencesQueryHandler';
import { PostgresExperienceOccurrences } from '@Contexts/Experiences/Infrastructure/PostgresExperienceOccurrences';
import { PostgresExperienceQueries } from '@Contexts/Experiences/Infrastructure/PostgresExperienceQueries';
import { PostgresExperiences } from '@Contexts/Experiences/Infrastructure/PostgresExperiences';

/**
 * Experiences (ADR 154, ADR 155, the experience-catalog storm), wired to the database: what can be done somewhere, drafted, described,
 * placed, given an access mode, opening hours, best times to visit and dated occurrences, and published by its organiser, and found near
 * a place and on dates by anyone. `organisers` answers, from Accounts,
 * what an account is to an organisation and whether it accepted the terms in force (ExperienceOrganisers); `clock` is Akoste's one now.
 * Translations, prices, photos, moderation and the reactions to other contexts come with the next slices of the storm.
 */
export function experiencesWiring(database: PostgresDatabase, organisers: IExperienceOrganisers, clock: Clock) {
  const experiences = new PostgresExperiences(database);
  const occurrences = new PostgresExperienceOccurrences(database);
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
      {
        event: SetOpeningHoursCommandEvent,
        handlers: [new SetOpeningHoursCommandHandler(experiences, organisers, clock)],
      },
      {
        event: SetBestTimesCommandEvent,
        handlers: [new SetBestTimesCommandHandler(experiences, organisers, clock)],
      },
      {
        event: ScheduleOccurrencesCommandEvent,
        handlers: [new ScheduleOccurrencesCommandHandler(experiences, occurrences, organisers, clock)],
      },
      {
        event: CancelOccurrenceCommandEvent,
        handlers: [new CancelOccurrenceCommandHandler(occurrences, organisers, clock)],
      },
    ],
    queries: [
      new GetExperienceQueryHandler(queries, organisers, clock),
      new GetExperienceOccurrencesQueryHandler(queries, organisers),
      new SearchExperiencesQueryHandler(queries),
      new GetMyExperiencesQueryHandler(queries, organisers),
    ],
  });

  return { module };
}
