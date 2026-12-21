import { Exception } from '@Architecture/Domain';

/** An agenda keeps a thing to do once: the same source's id on the same day, or the same title the same day at the same time. */
export class DuplicateAgendaEntry extends Exception {
  constructor(entryId: string) {
    super({
      service: 'Trips',
      type: 'DuplicateAgendaEntry',
      message: 'This is already in the agenda, on that day',
      context: { entryId },
    });
  }
}

/** An agenda holds at most 500 entries. */
export class TooManyAgendaEntries extends Exception {
  constructor() {
    super({
      service: 'Trips',
      type: 'TooManyAgendaEntries',
      message: 'An agenda holds at most 500 entries',
      context: {},
    });
  }
}

/** Things to do are searched around a real point, from a day to a later or the same day, 31 days at most. */
export class InvalidActivitySearch extends Exception {
  constructor(reason: string) {
    super({
      service: 'Trips',
      type: 'InvalidActivitySearch',
      message: `Things to do are searched around a point, on up to 31 days: ${reason}`,
      context: { reason },
    });
  }
}
