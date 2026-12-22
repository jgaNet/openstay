import { writeLocksOf } from './createApplication';

/** The write locks the environment asks for (ADR 216): global by default, resources only for a trial until ADR 214's rules are held. */
describe('writeLocksOf', () => {
  it('is global when nothing is asked', () => {
    expect(writeLocksOf({})).toBe('global');
    expect(writeLocksOf({ WRITE_LOCKS: 'global' })).toBe('global');
  });

  it('takes resources only for a trial, said so', () => {
    expect(() => writeLocksOf({ WRITE_LOCKS: 'resources' })).toThrow(/WRITE_LOCKS_TRIAL=true/);
    expect(writeLocksOf({ WRITE_LOCKS: 'resources', WRITE_LOCKS_TRIAL: 'true' })).toBe('resources');
  });

  it('refuses any other value at the start', () => {
    expect(() => writeLocksOf({ WRITE_LOCKS: 'none' })).toThrow(/global or resources/);
  });
});
