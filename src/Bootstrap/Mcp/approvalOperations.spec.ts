import { asOneOfTheCallersWaits, MAX_WAITS_PER_CALLER } from './approvalOperations';

/** A caller holds at most MAX_WAITS_PER_CALLER waits for an approval at once (ADR 158); others are answered without waiting. */
it('lets a caller wait at most the cap at once, counts each caller apart, and frees a wait once it ends', async () => {
  const releases: (() => void)[] = [];
  const wait = () => new Promise<string>(resolve => releases.push(() => resolve('waited')));

  const held = Array.from({ length: MAX_WAITS_PER_CALLER }, () => asOneOfTheCallersWaits('alice', wait));
  expect(await asOneOfTheCallersWaits('alice', wait)).toBeUndefined();
  const bob = asOneOfTheCallersWaits('bob', wait);

  releases.forEach(release => release());
  expect(await Promise.all(held)).toEqual(Array(MAX_WAITS_PER_CALLER).fill('waited'));
  expect(await bob).toBe('waited');
  expect(await asOneOfTheCallersWaits('alice', async () => 'again')).toBe('again');
});

it('frees the wait of a call that failed', async () => {
  for (let each = 0; each <= MAX_WAITS_PER_CALLER; each++)
    await expect(asOneOfTheCallersWaits('carol', () => Promise.reject(new Error('read failed')))).rejects.toThrow();
  expect(await asOneOfTheCallersWaits('carol', async () => 'ok')).toBe('ok');
});
