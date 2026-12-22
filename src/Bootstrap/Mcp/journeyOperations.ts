import { join } from 'node:path';

import { CommandEvent, Result } from '@Architecture/Domain';
import { Application, ExecutionContext } from '@Architecture/Application';

import { AbandonJourneyCommandEvent } from '@Contexts/Journeys/Application/Commands/AbandonJourney/AbandonJourneyCommandEvent';
import { ChangeJourneyConstraintsCommandEvent } from '@Contexts/Journeys/Application/Commands/ChangeJourneyConstraints/ChangeJourneyConstraintsCommandEvent';
import { ChooseJourneyListingCommandEvent } from '@Contexts/Journeys/Application/Commands/ChooseJourneyListing/ChooseJourneyListingCommandEvent';
import { NoteJourneyQuoteCommandEvent } from '@Contexts/Journeys/Application/Commands/NoteJourneyQuote/NoteJourneyQuoteCommandEvent';
import { StartBookingJourneyCommandEvent } from '@Contexts/Journeys/Application/Commands/StartBookingJourney/StartBookingJourneyCommandEvent';
import { GetJourneyQueryHandler } from '@Contexts/Journeys/Application/Queries/GetJourney/GetJourneyQueryHandler';
import { GetMyJourneysQueryHandler } from '@Contexts/Journeys/Application/Queries/GetMyJourneys/GetMyJourneysQueryHandler';
import { JourneyConstraintsInput } from '@Contexts/Journeys/Domain/Journey/DTOs';
import {
  ChangeJourneyConstraintsBodySchema,
  ChooseJourneyListingBodySchema,
  GetJourneyResSchema,
  ListJourneysResSchema,
  NoteJourneyQuoteBodySchema,
  StartBookingJourneyBodySchema,
} from '@Contexts/Journeys/Presentation/API/REST/Routes/journeys.routes.schema';

import { EXPOSURE_DIR, Exposure, loadExposures } from './exposure';
import { answer, listed, outcomeOf, underPath, type Answers, type JsonSchema, type Operation } from './table';

type Input = Record<string, unknown>;
type Build = (input: Input) => CommandEvent<unknown>;

const JOURNEY = answer(GetJourneyResSchema as unknown as Answers);
const schema = (s: unknown) => s as JsonSchema;
const JOURNEY_ID = {
  type: 'object',
  required: ['journeyId'],
  properties: { journeyId: { type: 'string' } },
} as JsonSchema;
const journeyId = (input: Input) => String(input.journeyId);
const constraintsOf = ({ place, dates, party, budget }: Input): JourneyConstraintsInput =>
  ({ place, dates, party, budget }) as JourneyConstraintsInput;

const readJourney = (application: Application, context: ExecutionContext, id: string) =>
  application.getModule('Journeys').getQuery(GetJourneyQueryHandler).handle({ id }, context);

/** A command on a journey, then the journey as it now is, with its next step: what the assistant follows next (ADR 195). */
function onJourney(
  name: string,
  input: JsonSchema,
  build: Build,
  idOf: (input: Input, result: unknown) => string,
): Operation {
  return {
    name,
    kind: 'command',
    context: 'Journeys',
    anonymous: false,
    idempotent: false,
    input,
    output: JOURNEY,
    command: build,
    async run(given, context, application) {
      const outcome = await outcomeOf(build(given), context);
      if (outcome.isFailure()) return outcome;
      return readJourney(application, context, idOf(given, outcome.data));
    },
  };
}

/**
 * Journeys over MCP (ADR 195): a person's goal of booking a place, kept by Akoste so that any conversation picks it up — started,
 * changed, its listing chosen, its quote noted, abandoned, and read with where it stands and its one next step. A command answers the
 * journey as it now is. They are offered only behind the JOURNEYS switch (ADR 196): this table and its fragments, under
 * `exposure/journeys`, are added to the catalogue by `offeredCatalogue()` when it is on, and are not in the published contract.
 */
export const journeyOperations: Operation[] = [
  onJourney(
    'StartBookingJourney',
    schema(StartBookingJourneyBodySchema),
    input => StartBookingJourneyCommandEvent.set(constraintsOf(input)),
    (_input, result) => (result as { id: string }).id,
  ),
  onJourney(
    'ChangeJourneyConstraints',
    underPath(['journeyId'], schema(ChangeJourneyConstraintsBodySchema)),
    input => ChangeJourneyConstraintsCommandEvent.set({ journeyId: journeyId(input), changes: constraintsOf(input) }),
    journeyId,
  ),
  onJourney(
    'ChooseJourneyListing',
    underPath(['journeyId'], schema(ChooseJourneyListingBodySchema)),
    input => ChooseJourneyListingCommandEvent.set({ journeyId: journeyId(input), listingId: String(input.listingId) }),
    journeyId,
  ),
  onJourney(
    'NoteJourneyQuote',
    underPath(['journeyId'], schema(NoteJourneyQuoteBodySchema)),
    input => NoteJourneyQuoteCommandEvent.set({ journeyId: journeyId(input), quoteId: String(input.quoteId) }),
    journeyId,
  ),
  onJourney(
    'AbandonJourney',
    JOURNEY_ID,
    input => AbandonJourneyCommandEvent.set({ journeyId: journeyId(input) }),
    journeyId,
  ),
  {
    name: 'GetJourney',
    kind: 'query',
    context: 'Journeys',
    anonymous: false,
    idempotent: true,
    input: JOURNEY_ID,
    output: JOURNEY,
    async run(input, context, application) {
      return readJourney(application, context, journeyId(input));
    },
  },
  {
    name: 'GetMyJourneys',
    kind: 'query',
    context: 'Journeys',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', properties: {} },
    output: answer(ListJourneysResSchema as unknown as Answers),
    async run(_input, context, application) {
      const result = await application.getModule('Journeys').getQuery(GetMyJourneysQueryHandler).handle({}, context);
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
];

/** Where the journey tools' fragments are, beside the others and apart from them, so that the published contract leaves them out. */
export const JOURNEY_EXPOSURE_DIR = join(EXPOSURE_DIR, 'journeys');

/**
 * The catalogue the MCP server offers (ADR 196): every operation's fragment and the transport's table, and with the JOURNEYS switch on,
 * the journey tools beside them. Off, nothing is added, and every tool answers as it does without the switch.
 */
export function offeredCatalogue(
  root: string,
  base: { exposures: Exposure[]; operations: Operation[] },
  { journeys }: { journeys: boolean },
): { exposures: Exposure[]; operations: Operation[] } {
  if (!journeys) return base;
  return {
    exposures: [...base.exposures, ...loadExposures(root, JOURNEY_EXPOSURE_DIR)],
    operations: [...base.operations, ...journeyOperations],
  };
}
