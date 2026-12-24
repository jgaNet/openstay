import { Pill } from '@web/components/atoms/Pill';
import { statusWord, type Listing } from '@web/stores/host';

/** A listing's status, and beside it whether its host left it out of the search; an archived one shows no more. */
export function ListingPills({ listing: l }: { listing: Listing }) {
  return (
    <>
      <Pill kind={l.status}>{statusWord(l.status)}</Pill>
      {l.visibility === 'unlisted' && l.status !== 'archived' && (
        <>
          {' '}
          <Pill kind="unlisted">{statusWord('unlisted')}</Pill>
        </>
      )}
    </>
  );
}
