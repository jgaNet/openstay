import { Badge } from '@web/components/atoms/Badge';

/**
 * A listing's title, and its status as a badge (`data-status`) when it has one: the line under a host's view of one listing (the
 * photo manager, the listing editor).
 */
export function ListingTitleRow({
  title,
  status,
  statusLabel,
}: {
  title: string;
  status?: string | null;
  statusLabel?: string;
}) {
  return (
    <div class="row">
      <strong>{title}</strong>
      {status ? <Badge status={status}>{statusLabel || status}</Badge> : null}
    </div>
  );
}
