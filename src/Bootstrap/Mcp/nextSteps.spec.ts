import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { nextStepsOf, nextStepsText } from './nextSteps';
import { COMPOSED_TOOLS } from './composed';

const booking = (fields: Record<string, unknown>) => ({
  id: 'bk-1',
  status: 'confirmed',
  total: 30000,
  paidAt: null,
  stay: 'upcoming',
  ...fields,
});

describe('The steps an assistant may propose after an answer', () => {
  it('asks the traveller to pay a stay confirmed and not paid, before it lapses', () => {
    const [step] = nextStepsOf('get_my_bookings', { items: [booking({})] });
    expect(step).toContain('confirmed but not paid');
    expect(step).toContain('"PayBooking"');
    expect(nextStepsOf('show_traveller_dashboard', { items: [booking({})] })).toEqual([step]);
  });

  it('follows a paid stay: arrival instructions to come, arrival under way, review once over', () => {
    const paid = '2027-01-01T00:00:00.000Z';
    expect(nextStepsOf('get_my_bookings', { items: [booking({ paidAt: paid })] })[0]).toContain(
      'get_arrival_instructions',
    );
    expect(nextStepsOf('get_my_bookings', { items: [booking({ paidAt: paid, stay: 'ongoing' })] })[0]).toContain(
      'confirm_arrival',
    );
    expect(nextStepsOf('get_my_bookings', { items: [booking({ paidAt: paid, stay: 'past' })] })[0]).toContain(
      'review_stay',
    );
  });

  it('asks the host of a paid stay to come for the arrival instructions and the local tips', () => {
    const [step] = nextStepsOf('get_host_bookings', {
      items: [booking({ paidAt: '2027-01-01T00:00:00.000Z' })],
    });
    expect(step).toContain('set_arrival_instructions');
    expect(step).toContain('set_local_tips');
  });

  it('proposes a search to a traveller with no booking, and to one whose booking did not become a stay', () => {
    expect(nextStepsOf('get_my_bookings', { items: [] })[0]).toContain('show_search_results');
    expect(nextStepsOf('get_my_bookings', { items: [booking({ status: 'lapsed' })] })[0]).toContain(
      'show_search_results',
    );
  });

  it('reads a single booking from the side of its reader: a host answers a request, a traveller waits for it', () => {
    const request = booking({ status: 'requested', cancellationNow: undefined });
    expect(nextStepsOf('get_host_bookings', { items: [request] })[0]).toContain('accept_booking_request');
    expect(
      nextStepsOf('get_booking', { ...request, cancellationNow: { by: 'traveller', refundable: 0 } })[0],
    ).toContain('waits for the host');
    expect(
      nextStepsOf('show_booking', { ...booking({}), cancellationNow: { by: 'host', refundable: 0 } })[0],
    ).toContain('awaits its traveller');
  });

  it('proposes to book a quote on the approval, with its id', () => {
    expect(nextStepsOf('show_quote', { id: 'q-1', validUntil: '2027-01-01T00:30:00.000Z' })[0]).toContain(
      'operation "BookStay", with quoteId q-1',
    );
  });

  it('proposes to widen a search that found nothing, and to look closer at one that found places', () => {
    expect(nextStepsOf('show_search_results', { items: [] })[0]).toContain('widen the search');
    expect(nextStepsOf('search_accommodations', { items: [{ id: 'l-1' }] }).join(' ')).toContain(
      'create_booking_quote',
    );
  });

  it('proposes to complete a draft listing through its checklist', () => {
    expect(nextStepsOf('get_my_listings', { items: [{ id: 'l-1', title: 'Loft', status: 'draft' }] })).toEqual([
      'The listing l-1 “Loft” is a draft: get_listing_checklist to complete and publish it.',
    ]);
  });

  it('says nothing after an answer that calls for nothing in particular, and at most four steps', () => {
    expect(nextStepsOf('get_platform_fees', { month: '2027-01' })).toEqual([]);
    expect(nextStepsText([])).toBeUndefined();
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `l-${i}`, status: 'draft' }));
    expect(nextStepsOf('get_my_listings', { items: many })).toHaveLength(4);
  });

  it('names only tools the server serves, the journey tools among them when their switch is on', () => {
    const named = (directory: string) =>
      readdirSync(directory)
        .filter(file => file.endsWith('.yaml'))
        .map(file => /\n {2}name: (\S+)/.exec(readFileSync(join(directory, file), 'utf8'))![1]);
    const tools = new Set([
      ...named('exposure'),
      ...named(join('exposure', 'journeys')),
      ...COMPOSED_TOOLS.map(composed => composed.tool.name),
    ]);
    const source = readFileSync(join('src', 'Bootstrap', 'Mcp', 'nextSteps.ts'), 'utf8');
    const used = [...source.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)].map(match => match[1]);
    expect(used.filter(name => !tools.has(name))).toEqual([]);
  });
});
