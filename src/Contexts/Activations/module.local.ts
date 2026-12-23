import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

import { ReserveFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/ReserveFeature/ReserveFeatureCommandEvent';
import { ReserveFeatureCommandHandler } from '@Contexts/Activations/Application/Commands/ReserveFeature/ReserveFeatureCommandHandler';
import { AddFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/AddFeatureBeneficiary/AddFeatureBeneficiaryCommandEvent';
import { AddFeatureBeneficiaryCommandHandler } from '@Contexts/Activations/Application/Commands/AddFeatureBeneficiary/AddFeatureBeneficiaryCommandHandler';
import { RemoveFeatureBeneficiaryCommandEvent } from '@Contexts/Activations/Application/Commands/RemoveFeatureBeneficiary/RemoveFeatureBeneficiaryCommandEvent';
import { RemoveFeatureBeneficiaryCommandHandler } from '@Contexts/Activations/Application/Commands/RemoveFeatureBeneficiary/RemoveFeatureBeneficiaryCommandHandler';
import { ExtendFeatureReservationCommandEvent } from '@Contexts/Activations/Application/Commands/ExtendFeatureReservation/ExtendFeatureReservationCommandEvent';
import { ExtendFeatureReservationCommandHandler } from '@Contexts/Activations/Application/Commands/ExtendFeatureReservation/ExtendFeatureReservationCommandHandler';
import { OpenFeatureCommandEvent } from '@Contexts/Activations/Application/Commands/OpenFeature/OpenFeatureCommandEvent';
import { OpenFeatureCommandHandler } from '@Contexts/Activations/Application/Commands/OpenFeature/OpenFeatureCommandHandler';
import { SweepFeatureReservationsCommandEvent } from '@Contexts/Activations/Application/Commands/SweepFeatureReservations/SweepFeatureReservationsCommandEvent';
import { SweepFeatureReservationsCommandHandler } from '@Contexts/Activations/Application/Commands/SweepFeatureReservations/SweepFeatureReservationsCommandHandler';
import { ApprovalGrantedIntegrationEventHandler } from '@Contexts/Activations/Application/Events/ApprovalGrantedIntegrationEventHandler';
import { FeatureBeneficiaryAddedHandler } from '@Contexts/Activations/Application/Events/FeatureBeneficiaryAddedHandler';
import { FeatureBeneficiaryRemovedHandler } from '@Contexts/Activations/Application/Events/FeatureBeneficiaryRemovedHandler';
import { FeatureOpenedHandler } from '@Contexts/Activations/Application/Events/FeatureOpenedHandler';
import { FeatureReservationEndingHandler } from '@Contexts/Activations/Application/Events/FeatureReservationEndingHandler';
import { FeatureReservationExtendedHandler } from '@Contexts/Activations/Application/Events/FeatureReservationExtendedHandler';
import { FeatureReservedHandler } from '@Contexts/Activations/Application/Events/FeatureReservedHandler';
import { IAdministrators } from '@Contexts/Activations/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Activations/Application/Ports/IApprovals';
import { IBeneficiaries } from '@Contexts/Activations/Application/Ports/IBeneficiaries';
import { GetFeatureQueryHandler } from '@Contexts/Activations/Application/Queries/GetFeature/GetFeatureQueryHandler';
import { GetMyReservedFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/GetMyReservedFeatures/GetMyReservedFeaturesQueryHandler';
import { ListFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/ListFeatures/ListFeaturesQueryHandler';
import { ListReservedFeaturesQueryHandler } from '@Contexts/Activations/Application/Queries/ListReservedFeatures/ListReservedFeaturesQueryHandler';
import {
  FeatureBeneficiaryAddedEvent,
  FeatureBeneficiaryRemovedEvent,
  FeatureOpenedEvent,
  FeatureReservationEndingEvent,
  FeatureReservationExtendedEvent,
  FeatureReservedEvent,
} from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationEvents';
import {
  RESERVABLE_FEATURES,
  ReservableFeatures,
} from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { PostgresFeatureActivationQueries } from '@Contexts/Activations/Infrastructure/PostgresFeatureActivationQueries';
import { PostgresFeatureActivations } from '@Contexts/Activations/Infrastructure/PostgresFeatureActivations';

/**
 * The Activations context, wired to the database (ADR 223, the feature-reservations storm): the features the code declares reservable
 * (`features`, the release's own catalogue unless a test gives another) and the activation of each — open to everyone, or reserved to
 * some organisations and accounts until a date. An administrator, whom `administrators` answers from Accounts, reserves a feature,
 * adds or takes out a beneficiary, extends the date or opens it early, each on their approval when an assistant asks for it
 * (`approvals`, ADR 117), each one audit entry; `beneficiaries` answers from Accounts whether a beneficiary exists and whom an account
 * answers for; `clock` is the one now. The leader's sweep tells the beneficiaries thirty days before a reservation ends and opens it at
 * its date.
 *
 * `queries` is the read side a reservable feature's context adapts its own port over: whether a feature is open to an organisation or
 * an account at a time (ADR 223). Nothing consumes it yet.
 */
export function activationsWiring(
  database: PostgresDatabase,
  administrators: IAdministrators,
  beneficiaries: IBeneficiaries,
  approvals: IApprovals,
  clock: Clock,
  features: ReservableFeatures = RESERVABLE_FEATURES,
) {
  const activations = new PostgresFeatureActivations(database);
  const queries = new PostgresFeatureActivationQueries(database);

  const module = new Module({
    name: 'Activations',
    commands: [
      {
        event: ReserveFeatureCommandEvent,
        handlers: [
          new ReserveFeatureCommandHandler(activations, features, administrators, beneficiaries, clock, approvals),
        ],
      },
      {
        event: AddFeatureBeneficiaryCommandEvent,
        handlers: [
          new AddFeatureBeneficiaryCommandHandler(
            activations,
            features,
            administrators,
            beneficiaries,
            clock,
            approvals,
          ),
        ],
      },
      {
        event: RemoveFeatureBeneficiaryCommandEvent,
        handlers: [new RemoveFeatureBeneficiaryCommandHandler(activations, features, administrators, clock, approvals)],
      },
      {
        event: ExtendFeatureReservationCommandEvent,
        handlers: [new ExtendFeatureReservationCommandHandler(activations, features, administrators, clock, approvals)],
      },
      {
        event: OpenFeatureCommandEvent,
        handlers: [new OpenFeatureCommandHandler(activations, features, administrators, clock, approvals)],
      },
      {
        event: SweepFeatureReservationsCommandEvent,
        handlers: [new SweepFeatureReservationsCommandHandler(activations, clock)],
      },
    ],
    queries: [
      new ListFeaturesQueryHandler(queries, features, administrators, clock),
      new GetFeatureQueryHandler(queries, features, administrators, clock),
      new ListReservedFeaturesQueryHandler(queries, features, clock),
      new GetMyReservedFeaturesQueryHandler(queries, features, beneficiaries, clock),
    ],
    domainEvents: [
      { event: FeatureReservedEvent, handlers: [new FeatureReservedHandler()] },
      { event: FeatureBeneficiaryAddedEvent, handlers: [new FeatureBeneficiaryAddedHandler()] },
      { event: FeatureBeneficiaryRemovedEvent, handlers: [new FeatureBeneficiaryRemovedHandler()] },
      { event: FeatureReservationExtendedEvent, handlers: [new FeatureReservationExtendedHandler()] },
      { event: FeatureOpenedEvent, handlers: [new FeatureOpenedHandler()] },
      { event: FeatureReservationEndingEvent, handlers: [new FeatureReservationEndingHandler(features)] },
    ],
    integrationEvents: [
      {
        event: ApprovalGrantedIntegrationEvent,
        handlers: [new ApprovalGrantedIntegrationEventHandler(approvals, clock)],
      },
    ],
  });

  return { module, queries };
}
