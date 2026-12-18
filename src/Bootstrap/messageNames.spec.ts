import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * One bus routes every command and every fact by its name (ADR 181): two contexts that name a command, a query or a domain
 * event alike would each answer the other's. The application refuses at start a module that lists a name another one lists;
 * this reads the contexts' tree for the names nobody lists yet, a fact no handler subscribes to included.
 */
const KINDS = ['CommandEvent', 'QueryEvent', 'DomainEvent'];
const declaration = new RegExp(`export class (\\w+) extends (${KINDS.join('|')})\\b`, 'g');

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('the names on the bus', () => {
  it('each command, query and domain event of the contexts has a name of its own', () => {
    const where = new Map<string, string[]>();
    for (const file of files(join(process.cwd(), 'src', 'Contexts'))) {
      for (const [, name] of readFileSync(file, 'utf8').matchAll(declaration)) {
        where.set(name, [...(where.get(name) ?? []), relative(process.cwd(), file)]);
      }
    }

    const twice = [...where]
      .filter(([, places]) => places.length > 1)
      .map(([name, places]) => `${name}: ${places.join(', ')}`);

    expect(twice).toEqual([]);
    expect(where.size).toBeGreaterThan(100);
  });
});
