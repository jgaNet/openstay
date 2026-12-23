import { writeLocksOf } from './createApplication';

/** The write locks the environment asks for (ADR 217, ADR 218): global by default, resources when asked. */
describe('writeLocksOf', () => {
  it('is global when nothing is asked', () => {
    expect(writeLocksOf({})).toBe('global');
    expect(writeLocksOf({ WRITE_LOCKS: 'global' })).toBe('global');
  });

  it('takes resources when asked, now that every rule the global lock held is held by a lock of its own (ADR 218)', () => {
    expect(writeLocksOf({ WRITE_LOCKS: 'resources' })).toBe('resources');
  });

  it('refuses any other value at the start', () => {
    expect(() => writeLocksOf({ WRITE_LOCKS: 'none' })).toThrow(/global or resources/);
  });
});
