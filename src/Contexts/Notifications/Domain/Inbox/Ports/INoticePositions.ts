/**
 * Where a notice stands among those owed to an account: a number that grows with the order they were owed in, or null when the notice
 * is not one of that account's. The fact the inbox needs to move its mark forward only.
 */
export interface INoticePositions {
  positionOf(accountId: string, noticeId: string): Promise<number | null>;
}
