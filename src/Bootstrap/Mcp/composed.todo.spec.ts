import { addDays, COMPOSED_BY_NAME, type Answer } from './composed';

/**
 * What is due, around a stay's reviews (ADR 59): a stay is reviewed from the day after its check-out up to 14 days after it, so the
 * list proposes a review on those days only — never on the check-out day, when the stay already reads past and Reviews refuses it.
 */
const TODAY = '2026-12-19';
const todo = COMPOSED_BY_NAME.get('show_my_todo')!;

async function due(checkOut: string) {
  const booking = {
    id: 'b-1',
    listingId: 'l-1',
    status: 'confirmed',
    stay: 'past',
    checkIn: addDays(checkOut, -2),
    checkOut,
    paidAt: '2026-12-01T10:00:00Z',
    total: 20000,
  };
  const ask = async (tool: string): Promise<Answer> => {
    if (tool === 'get_my_bookings') return { data: { items: [booking] } };
    if (tool === 'get_my_listings')
      return { data: { items: [{ id: 'l-1', title: 'The blue house', status: 'published' }] } };
    if (tool === 'get_host_bookings') return { data: { items: [booking] } };
    return { data: { items: [] } };
  };
  const answer = await todo.compose({}, ask, TODAY);
  const items = ('data' in answer ? answer.data.items : []) as { kind: string; dueBy?: string }[];
  return items.filter(item => item.kind === 'review-stay' || item.kind === 'review-guest');
}

describe('show_my_todo, the reviews of a stay (ADR 59)', () => {
  it('proposes no review on the check-out day', async () => {
    expect(await due(TODAY)).toEqual([]);
  });

  it('proposes both reviews from the day after the check-out, due 14 days after it', async () => {
    const yesterday = addDays(TODAY, -1);
    expect(await due(yesterday)).toEqual([
      expect.objectContaining({ kind: 'review-stay', dueBy: addDays(yesterday, 14) }),
      expect.objectContaining({ kind: 'review-guest', dueBy: addDays(yesterday, 14) }),
    ]);
  });

  it('still proposes them on the last day of the window, and no more after it', async () => {
    expect(await due(addDays(TODAY, -14))).toHaveLength(2);
    expect(await due(addDays(TODAY, -15))).toEqual([]);
  });
});
