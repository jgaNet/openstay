import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * An administrator's check is the guard's (hardening PR 17): a handler that is given the administrators asks them in `guard()`,
 * before `execute()` reads or decides anything, so a new handler copied from one cannot forget it among the lines that do the
 * work. The handlers below ask them in `execute()` because what they answer depends on the thing read — its owner may, and so
 * may an administrator — or because they ask who the administrators are, not whether the caller is one; each says why.
 */
const ASKED_IN_EXECUTE: Record<string, string> = {
  'Support/Application/Commands/WriteToTicket/WriteToTicketCommandHandler.ts':
    'the ticket’s account or an administrator',
  'Support/Application/Commands/CloseTicket/CloseTicketCommandHandler.ts': 'the ticket’s account or an administrator',
  'Support/Application/Queries/GetTicket/GetTicketQueryHandler.ts': 'the ticket’s account or an administrator',
  'Support/Application/Queries/GetClaim/GetClaimQueryHandler.ts': 'a party to the claim or an administrator',
  'Support/Application/Queries/GetBookingClaims/GetBookingClaimsQueryHandler.ts':
    'a party to the booking or an administrator',
  'Tracker/Application/Queries/GetOperation/GetOperationQueryHandler.ts': 'the operation’s caller or an administrator',
  'Listings/Application/Queries/GetListingHistory/GetListingHistoryQueryHandler.ts':
    'names who changed the listing, an administrator as such: no access check',
  'Notifications/Application/Events/TeamMessageSentIntegrationEventHandler.ts':
    'tells the administrators a message came: no access check',
};

const CONTEXTS = join(process.cwd(), 'src/Contexts');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
const handlers = files(CONTEXTS).filter(path => /Handler\.ts$/.test(path));

/** The body of a method of the class, from its name to the brace that closes it. */
function body(source: string, method: string): string {
  const start = source.search(new RegExp(`\\n  (?:protected )?async ${method}\\(`));
  if (start < 0) return '';
  const open = source.indexOf('{\n', source.indexOf(')', start));
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

describe('the administrators’ check', () => {
  const given = handlers.filter(path =>
    /\bprivate readonly administrators: IAdministrators\b/.test(readFileSync(path, 'utf8')),
  );

  it('is asked in guard() by every handler given the administrators, unless it says why not', () => {
    const astray = given
      .map(path => relative(CONTEXTS, path))
      .filter(path => !(path in ASKED_IN_EXECUTE))
      .filter(path => !/this\.administrators\./.test(body(readFileSync(join(CONTEXTS, path), 'utf8'), 'guard')));
    expect(astray).toEqual([]);
  });

  it('names no handler in its exceptions that is gone, or that asks in guard() after all', () => {
    const stale = Object.keys(ASKED_IN_EXECUTE).filter(path => {
      const full = join(CONTEXTS, path);
      if (!handlers.includes(full)) return true;
      return /this\.administrators\./.test(body(readFileSync(full, 'utf8'), 'guard'));
    });
    expect(stale).toEqual([]);
  });

  it('finds the handlers it holds', () => {
    expect(given.length).toBeGreaterThan(40);
  });
});
