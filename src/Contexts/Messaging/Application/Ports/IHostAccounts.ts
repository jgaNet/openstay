/** What Messaging asks Listings (ADR 133): every account that hosts a listing that is not archived. */
export interface IHostAccounts {
  hostIds(): Promise<string[]>;
}
