import { COUNTRY_CODES } from './Country';
import { ArrivalInstructions } from './ArrivalInstructions';
import { COUNTRY_TIME_ZONES, instantIn, TimeZone } from './TimeZone';

describe('a listing’s time zone (feature arrival-held-payout)', () => {
  it('takes a name of the tz database, and refuses anything else by name', () => {
    expect(TimeZone.create('Europe/Paris').data?.name).toBe('Europe/Paris');
    expect(TimeZone.create('America/Guadeloupe').data?.name).toBe('America/Guadeloupe');
    for (const wrong of ['Paris', 'europe/paris', 'GMT+1', '', 42, null, 'Europe/Nowhere']) {
      expect(TimeZone.create(wrong).error?.type).toBe('InvalidTimeZone');
    }
  });

  it('has a main zone for every country a listing may be in, each one the runtime knows', () => {
    for (const country of COUNTRY_CODES) {
      expect(TimeZone.create(COUNTRY_TIME_ZONES[country]).isSuccess()).toBe(true);
      expect(TimeZone.ofCountry(country).name).toBe(COUNTRY_TIME_ZONES[country]);
    }
  });

  it('reads a day’s wall-clock time in the zone, summer and winter', () => {
    expect(instantIn('Europe/Paris', '2026-07-10', '16:00').toISOString()).toBe('2026-07-10T14:00:00.000Z');
    expect(instantIn('Europe/Paris', '2026-12-10', '16:00').toISOString()).toBe('2026-12-10T15:00:00.000Z');
    expect(instantIn('America/Guadeloupe', '2026-12-10', '16:00').toISOString()).toBe('2026-12-10T20:00:00.000Z');
    expect(instantIn('Asia/Tokyo', '2026-12-10', '15:00').toISOString()).toBe('2026-12-10T06:00:00.000Z');
  });

  it('reads a time the clocks skip an hour later, and one they repeat the second time', () => {
    // Paris skips 02:00–03:00 on 29 March 2026 and repeats 02:00–03:00 on 25 October 2026.
    expect(instantIn('Europe/Paris', '2026-03-29', '02:30').toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(instantIn('Europe/Paris', '2026-10-25', '02:30').toISOString()).toBe('2026-10-25T01:30:00.000Z');
  });
});

describe('arrival instructions', () => {
  it('are text of 1 to 2,000 characters once trimmed', () => {
    expect(ArrivalInstructions.create('  Key box by the door, code 4821.  ').data?.text).toBe(
      'Key box by the door, code 4821.',
    );
    for (const wrong of ['', '   ', 'x'.repeat(2001), 12, null]) {
      expect(ArrivalInstructions.create(wrong).error?.type).toBe('InvalidArrivalInstructions');
    }
  });
});
