import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { SqliteCalendars } from '@Contexts/Booking/Infrastructure/SqliteCalendars';

describe('SqliteCalendars', () => {
  it('keeps, in the order given, the listings with none of the nights taken', async () => {
    const source = SqliteDataSource.open(':memory:');
    const calendars = new SqliteCalendars(source);
    source.database.exec('DELETE FROM calendar_nights');
    source.database.prepare("INSERT INTO calendar_nights (listing_id, night) VALUES ('b', '2026-05-02')").run();
    source.database.prepare("INSERT INTO calendar_nights (listing_id, night) VALUES ('c', '2026-05-03')").run();

    expect(await calendars.canGiveEvery(['c', 'b', 'a'], ['2026-05-01', '2026-05-02'])).toEqual(['c', 'a']);
  });

  it('tells which of these nights of a listing it cannot give, in date order', async () => {
    const source = SqliteDataSource.open(':memory:');
    const calendars = new SqliteCalendars(source);
    source.database.exec('DELETE FROM calendar_nights');
    source.database.prepare("INSERT INTO calendar_nights (listing_id, night) VALUES ('a', '2026-05-03')").run();
    source.database.prepare("INSERT INTO calendar_nights (listing_id, night) VALUES ('a', '2026-05-01')").run();
    source.database.prepare("INSERT INTO calendar_nights (listing_id, night) VALUES ('b', '2026-05-02')").run();

    expect(await calendars.takenAmong('a', ['2026-05-03', '2026-05-02', '2026-05-01'])).toEqual([
      '2026-05-01',
      '2026-05-03',
    ]);
  });
});
