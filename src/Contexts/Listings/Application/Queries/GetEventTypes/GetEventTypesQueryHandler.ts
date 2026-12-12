import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { EVENT_TYPES, EventType } from '@Contexts/Listings/Domain/Listing/EventVenue';
import { settingLanguageOf } from '@Contexts/Listings/Application/SettingLabels';

/** An event a venue may take, as a reader reads it: its name and its label in the reader's language. */
export interface EventTypeView {
  name: EventType;
  label: string;
}

const LABELS: Record<'fr' | 'en', Record<EventType, string>> = {
  fr: {
    wedding: 'Mariage',
    birthday: 'Anniversaire',
    'family-party': 'Fête de famille',
    seminar: 'Séminaire ou réunion',
    'association-party': "Fête d'association",
    concert: 'Concert ou spectacle',
    other: 'Autre événement',
  },
  en: {
    wedding: 'Wedding',
    birthday: 'Birthday',
    'family-party': 'Family party',
    seminar: 'Seminar or meeting',
    'association-party': 'Association party',
    concert: 'Concert or show',
    other: 'Other event',
  },
};

/**
 * The events a venue may take (the event-venues storm), in the closed list's order, labelled in the reader's language (French, else
 * English). Anyone reads them.
 */
export class GetEventTypesQueryHandler extends QueryHandler<
  null,
  { acceptLanguage?: string | null },
  IResult<EventTypeView[]>
> {
  constructor() {
    super(null);
  }

  async execute(
    { acceptLanguage }: { acceptLanguage?: string | null },
    _context: ExecutionContext,
  ): Promise<IResult<EventTypeView[]>> {
    const language = settingLanguageOf(acceptLanguage);
    return Result.ok(EVENT_TYPES.map(name => ({ name, label: LABELS[language][name] })));
  }
}
