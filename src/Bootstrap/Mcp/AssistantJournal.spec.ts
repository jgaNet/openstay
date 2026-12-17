import { summarise } from './AssistantJournal';

describe('the assistant’s journal (ADR 172)', () => {
  it('sums the calls by tool, says the refusals by rule, the calls an assistant got wrong, each widget beside its twin', () => {
    const summary = summarise(
      '2027-05-01',
      '2027-05-30',
      [
        { client: 'chatgpt', tool: 'search_accommodations', outcome: 'ok', count: 9 },
        { client: 'chatgpt', tool: 'show_search_results', outcome: 'ok', count: 3 },
        {
          client: 'claude',
          tool: 'confirm_booking',
          outcome: 'approval-required',
          error: 'ApprovalRequired',
          count: 2,
        },
        { client: 'claude', tool: 'confirm_booking', outcome: 'refused', error: 'QuoteExpired', count: 1 },
        { client: 'direct', tool: 'get_quote', outcome: 'invalid-input', error: 'InvalidInput', count: 1 },
      ],
      [
        { view: 'show_search_results', data: 'search_accommodations' },
        { view: 'show_booking', data: 'get_booking' },
      ],
    );
    expect(summary.calls).toBe(16);
    expect(summary.tools[0]).toEqual({ tool: 'search_accommodations', calls: 9, ok: 9, refused: 0, errors: {} });
    expect(summary.tools.find(tool => tool.tool === 'confirm_booking')).toEqual({
      tool: 'confirm_booking',
      calls: 3,
      ok: 0,
      refused: 3,
      errors: { ApprovalRequired: 2, QuoteExpired: 1 },
    });
    expect(summary.failures).toEqual([
      { outcome: 'approval-required', tool: 'confirm_booking', count: 2 },
      { outcome: 'invalid-input', tool: 'get_quote', count: 1 },
    ]);
    expect(summary.twins).toEqual([
      { view: 'show_search_results', data: 'search_accommodations', viewCalls: 3, dataCalls: 9 },
    ]);
    expect(summary.clients).toEqual([
      { client: 'chatgpt', calls: 12 },
      { client: 'claude', calls: 3 },
      { client: 'direct', calls: 1 },
    ]);
  });
});
