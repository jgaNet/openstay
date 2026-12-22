import { JourneyParty } from './JourneyParty';

const typeOf = (result: { error?: unknown }) => (result.error as { type?: string } | undefined)?.type;

describe('JourneyParty', () => {
  it('keeps one adult or more, and no children when none are said', () => {
    expect(JourneyParty.create({ adults: 2, children: 1 }).data?.value).toEqual({ adults: 2, children: 1 });
    expect(JourneyParty.create({ adults: 1 }).data?.value).toEqual({ adults: 1, children: 0 });
  });

  it('refuses InvalidJourneyParty no adult, fewer than no children, and a part of a person', () => {
    expect(typeOf(JourneyParty.create({ adults: 0 }))).toBe('InvalidJourneyParty');
    expect(typeOf(JourneyParty.create({ adults: 2, children: -1 }))).toBe('InvalidJourneyParty');
    expect(typeOf(JourneyParty.create({ adults: 1.5 }))).toBe('InvalidJourneyParty');
  });

  it('is equal to the same party, and to no other', () => {
    const party = JourneyParty.create({ adults: 2 }).data!;
    expect(party.equals(JourneyParty.create({ adults: 2, children: 0 }).data!)).toBe(true);
    expect(party.equals(JourneyParty.create({ adults: 2, children: 1 }).data!)).toBe(false);
  });
});
