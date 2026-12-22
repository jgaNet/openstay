import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * A command that runs on an approval runs once on it, ever (ADR 203): its handler says so with `runKey`, which records the run in
 * the command's transaction, so that an approval recovered after a crash never runs its operation a second time. A handler that
 * uses an approval and forgets the key would run twice on a recovered approval; this reads the contexts' tree for one.
 */
function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith('Handler.ts') ? [path] : [];
  });
}

describe('the commands that run on an approval', () => {
  it('each runs once on its approval: its handler gives the approval as its run key', () => {
    const using = files(join(process.cwd(), 'src', 'Contexts')).filter(file =>
      /extends CommandHandler<[\s\S]*(approvals\.use\(|runOnApproval\()/.test(readFileSync(file, 'utf8')),
    );

    const keyless = using
      .filter(
        file =>
          !/protected override runKey\([^)]*\)[^{]*\{\s*return event\.payload\.approvalId \?\? null;/.test(
            readFileSync(file, 'utf8'),
          ),
      )
      .map(file => relative(process.cwd(), file));

    expect(using.length).toBeGreaterThanOrEqual(25);
    expect(keyless).toEqual([]);
  });
});
