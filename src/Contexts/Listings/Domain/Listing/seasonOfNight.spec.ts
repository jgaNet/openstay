import { seasonOfNight } from '@Contexts/Listings/Domain/Listing/Season';

describe('seasonOfNight', () => {
  it('is the season of one night: the night and the day after it', () => {
    const season = seasonOfNight('2030-02-28', 12000);

    expect(season.isFailure()).toBe(false);
    expect(season.data?.from).toBe('2030-02-28');
    expect(season.data?.to).toBe('2030-03-01');
    expect(season.data?.nightlyPrice).toBe(12000);
  });

  it('refuses a day that is not a real day, and a price below the least', () => {
    expect(seasonOfNight('2030-13-01', 12000).isFailure()).toBe(true);
    expect(seasonOfNight('2030-06-01', 99).isFailure()).toBe(true);
  });
});
