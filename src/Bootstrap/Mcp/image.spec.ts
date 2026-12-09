import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VIEWS } from './apps';

/**
 * The image the cluster runs (Dockerfile) holds every file the server reads from its working directory when it starts: the
 * exposure fragments and the MCP Apps views (ADR 135). A view missing from the image stops the server at its start, and with one
 * replica replaced by Recreate, the API with it.
 */
describe('the server’s image', () => {
  const dockerfile = readFileSync(join(process.cwd(), 'Dockerfile'), 'utf8');
  const ignored = readFileSync(join(process.cwd(), '.dockerignore'), 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  const copied = [...dockerfile.matchAll(/^COPY\s+(.+)\s+\S+$/gm)].flatMap(match => match[1].split(/\s+/));

  it('copies the directory of every view the server serves, and ignores none of them', () => {
    for (const view of VIEWS) {
      const top = view.file.split(/[\\/]/)[0];
      expect({ view: view.name, copied: copied.includes(top) }).toEqual({ view: view.name, copied: true });
      expect(ignored).not.toContain(top);
    }
  });

  it('copies the exposure fragments the catalogue is loaded from', () => {
    expect(copied).toContain('exposure');
    expect(ignored).not.toContain('exposure');
  });
});
