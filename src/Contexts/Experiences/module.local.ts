import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { AddExperiencePhotoCommandEvent } from '@Contexts/Experiences/Application/Commands/AddExperiencePhoto/AddExperiencePhotoCommandEvent';
import { AddExperiencePhotoCommandHandler } from '@Contexts/Experiences/Application/Commands/AddExperiencePhoto/AddExperiencePhotoCommandHandler';
import { AddExperiencePhotoFromUrlCommandEvent } from '@Contexts/Experiences/Application/Commands/AddExperiencePhotoFromUrl/AddExperiencePhotoFromUrlCommandEvent';
import { AddExperiencePhotoFromUrlCommandHandler } from '@Contexts/Experiences/Application/Commands/AddExperiencePhotoFromUrl/AddExperiencePhotoFromUrlCommandHandler';
import { ImportExperiencePhotosCommandEvent } from '@Contexts/Experiences/Application/Commands/ImportExperiencePhotos/ImportExperiencePhotosCommandEvent';
import { ImportExperiencePhotosCommandHandler } from '@Contexts/Experiences/Application/Commands/ImportExperiencePhotos/ImportExperiencePhotosCommandHandler';
import { RemoveExperiencePhotoCommandEvent } from '@Contexts/Experiences/Application/Commands/RemoveExperiencePhoto/RemoveExperiencePhotoCommandEvent';
import { RemoveExperiencePhotoCommandHandler } from '@Contexts/Experiences/Application/Commands/RemoveExperiencePhoto/RemoveExperiencePhotoCommandHandler';
import { ReorderExperiencePhotosCommandEvent } from '@Contexts/Experiences/Application/Commands/ReorderExperiencePhotos/ReorderExperiencePhotosCommandEvent';
import { ReorderExperiencePhotosCommandHandler } from '@Contexts/Experiences/Application/Commands/ReorderExperiencePhotos/ReorderExperiencePhotosCommandHandler';
import { ExperiencePhotoRemovedHandler } from '@Contexts/Experiences/Application/Events/ExperiencePhotoRemovedHandler';
import { ExperienceReinstatedHandler } from '@Contexts/Experiences/Application/Events/ExperienceReinstatedHandler';
import { ReportReversedIntegrationEventHandler } from '@Contexts/Experiences/Application/Events/ReportReversedIntegrationEventHandler';
import { ReportUpheldIntegrationEventHandler } from '@Contexts/Experiences/Application/Events/ReportUpheldIntegrationEventHandler';
import { AccountClosedIntegrationEventHandler } from '@Contexts/Experiences/Application/Events/AccountClosedIntegrationEventHandler';
import { ReinstateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/ReinstateExperience/ReinstateExperienceCommandEvent';
import { ReinstateExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/ReinstateExperience/ReinstateExperienceCommandHandler';
import { IExperiencePhotoFetcher } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFetcher';
import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { IApprovals } from '@Contexts/Experiences/Application/Ports/IApprovals';
import { ApprovalGrantedIntegrationEventHandler } from '@Contexts/Experiences/Application/Events/ApprovalGrantedIntegrationEventHandler';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';
import {
  ExperiencePhotoRemovedEvent,
  ExperienceReinstatedEvent,
} from '@Contexts/Experiences/Domain/Experience/ExperienceEvents';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import {
  ReportReversedIntegrationEvent,
  ReportUpheldIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { SharpExperiencePhotoNormaliser } from '@Contexts/Experiences/Infrastructure/SharpExperiencePhotoNormaliser';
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
import { TranslateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/TranslateExperience/TranslateExperienceCommandEvent';
import { TranslateExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/TranslateExperience/TranslateExperienceCommandHandler';
import { PriceExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandEvent';
import { PriceExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandHandler';
import { UnpublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/UnpublishExperience/UnpublishExperienceCommandEvent';
import { UnpublishExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/UnpublishExperience/UnpublishExperienceCommandHandler';
import { ArchiveExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/ArchiveExperience/ArchiveExperienceCommandEvent';
import { ArchiveExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/ArchiveExperience/ArchiveExperienceCommandHandler';
import { GetExperienceChecklistQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperienceChecklist/GetExperienceChecklistQueryHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { GetExperienceQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperience/GetExperienceQueryHandler';
import { GetExperienceOccurrencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetExperienceOccurrences/GetExperienceOccurrencesQueryHandler';
import { GetMyExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/GetMyExperiences/GetMyExperiencesQueryHandler';
import { SearchExperiencesQueryHandler } from '@Contexts/Experiences/Application/Queries/SearchExperiences/SearchExperiencesQueryHandler';
import { PostgresExperienceOccurrences } from '@Contexts/Experiences/Infrastructure/PostgresExperienceOccurrences';
import { PostgresExperienceQueries } from '@Contexts/Experiences/Infrastructure/PostgresExperienceQueries';
import { PostgresExperiences } from '@Contexts/Experiences/Infrastructure/PostgresExperiences';

/**
 * Experiences (ADR 167, ADR 168, the experience-catalog storm), wired to the database: what can be done somewhere, drafted, described
 * and translated, placed, given an access mode, an indicative price, opening hours, best times to visit and dated occurrences, published,
 * unpublished and archived by its organiser, its checklist read by its organiser side, and found near a place, on dates and by price by
 * anyone. `organisers` answers, from Accounts,
 * what an account is to an organisation, whether it accepted the terms in force and who is an administrator (ExperienceOrganisers);
 * `clock` is Akoste's one now.
 * `photoFiles` is the object store the photos' bytes are kept in — the listings' bucket under the experiences' prefix, the local
 * stand-in, or the one that refuses `PhotosNotConfigured` — and `photoFetcher` answers what an address holds, with the guards of a
 * listing photo's, through the building blocks' guarded fetch (ADR 157); both come from the composition root. Every photo is written
 * again with sharp before it is kept (ADR 157).
 * An upheld report of an experience (Moderation's ReportUpheld) suspends it by moderation, an administrator reinstates it, which the
 * audit log keeps (AdministratorDecided), an appeal that reverses the decision shows it again (Moderation's ReportReversed, ADR 154), and a closed account's own experiences are archived (Accounts' AccountClosed). `queries` is
 * exported for the adapter that answers Moderation's ReportableExperiences over this read model.
 * `approvals` is the person's approval of an engaging operation, asked of Accounts (ADR 100): a publication, an archiving and a
 * reinstatement asked with one use it, and Experiences runs its own when the person grants it on Akoste's page (Accounts'
 * ApprovalGranted, ADR 119).
 */
export function experiencesWiring(
  database: PostgresDatabase,
  organisers: IExperienceOrganisers,
  clock: Clock,
  photoFiles: IExperiencePhotoFiles,
  photoFetcher: IExperiencePhotoFetcher,
  approvals: IApprovals,
) {
  const experiences = new PostgresExperiences(database);
  const normaliser = new SharpExperiencePhotoNormaliser();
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
        event: TranslateExperienceCommandEvent,
        handlers: [new TranslateExperienceCommandHandler(experiences, organisers, clock)],
      },
      {
        event: PriceExperienceCommandEvent,
        handlers: [new PriceExperienceCommandHandler(experiences, organisers, clock)],
      },
      {
        event: PublishExperienceCommandEvent,
        handlers: [new PublishExperienceCommandHandler(experiences, organisers, clock, approvals)],
      },
      {
        event: UnpublishExperienceCommandEvent,
        handlers: [new UnpublishExperienceCommandHandler(experiences, organisers, clock)],
      },
      {
        event: ArchiveExperienceCommandEvent,
        handlers: [new ArchiveExperienceCommandHandler(experiences, organisers, clock, approvals)],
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
        handlers: [new CancelOccurrenceCommandHandler(experiences, occurrences, organisers, clock)],
      },
      {
        event: AddExperiencePhotoCommandEvent,
        handlers: [new AddExperiencePhotoCommandHandler(experiences, organisers, photoFiles, normaliser, clock)],
      },
      {
        event: AddExperiencePhotoFromUrlCommandEvent,
        handlers: [
          new AddExperiencePhotoFromUrlCommandHandler(
            experiences,
            organisers,
            photoFiles,
            photoFetcher,
            normaliser,
            clock,
          ),
        ],
      },
      {
        event: ImportExperiencePhotosCommandEvent,
        handlers: [
          new ImportExperiencePhotosCommandHandler(
            experiences,
            organisers,
            photoFiles,
            photoFetcher,
            normaliser,
            clock,
          ),
        ],
      },
      {
        event: ReorderExperiencePhotosCommandEvent,
        handlers: [new ReorderExperiencePhotosCommandHandler(experiences, organisers, clock)],
      },
      {
        event: RemoveExperiencePhotoCommandEvent,
        handlers: [new RemoveExperiencePhotoCommandHandler(experiences, organisers, clock)],
      },
      {
        event: ReinstateExperienceCommandEvent,
        handlers: [new ReinstateExperienceCommandHandler(experiences, organisers, clock, approvals)],
      },
    ],
    queries: [
      new GetExperienceQueryHandler(queries, organisers, clock),
      new GetExperienceOccurrencesQueryHandler(queries, organisers),
      new SearchExperiencesQueryHandler(queries),
      new GetMyExperiencesQueryHandler(queries, organisers),
      new GetExperienceChecklistQueryHandler(queries, organisers, clock),
    ],
    domainEvents: [
      { event: ExperiencePhotoRemovedEvent, handlers: [new ExperiencePhotoRemovedHandler(photoFiles)] },
      { event: ExperienceReinstatedEvent, handlers: [new ExperienceReinstatedHandler()] },
    ],
    integrationEvents: [
      { event: ReportUpheldIntegrationEvent, handlers: [new ReportUpheldIntegrationEventHandler(experiences, clock)] },
      {
        event: ReportReversedIntegrationEvent,
        handlers: [new ReportReversedIntegrationEventHandler(experiences, clock)],
      },
      {
        event: AccountClosedIntegrationEvent,
        handlers: [new AccountClosedIntegrationEventHandler(experiences, clock)],
      },
      {
        event: ApprovalGrantedIntegrationEvent,
        handlers: [new ApprovalGrantedIntegrationEventHandler(approvals, clock)],
      },
    ],
  });

  return { module, queries };
}
