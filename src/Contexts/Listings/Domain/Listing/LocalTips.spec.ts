import { LocalTips } from './LocalTips';

describe('a host’s local tips (feature local-tips)', () => {
  it('are text of 1 to 4,000 characters once trimmed', () => {
    expect(LocalTips.create('  Bakery on the square, open from 7am.  ').data?.text).toBe(
      'Bakery on the square, open from 7am.',
    );
    expect(LocalTips.create('x'.repeat(4000)).isSuccess()).toBe(true);
  });

  it('refuses anything else by name, InvalidLocalTips', () => {
    for (const wrong of ['', '   ', 'x'.repeat(4001), 12, null, undefined]) {
      expect(LocalTips.create(wrong).error?.type).toBe('InvalidLocalTips');
    }
  });
});
