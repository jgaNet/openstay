/** A message of a team conversation as it is read: the account reads `fromTeam` and never who wrote it; the team reads `senderId` too. */
export interface TeamMessageView {
  id: string;
  fromTeam: boolean;
  senderId: string;
  text: string;
  sentAt: string;
}

/** A team conversation as read by one side: its messages in the order sent, and how many the other side wrote that this side has not read. */
export interface TeamConversationView {
  id: string;
  accountId: string;
  messages: TeamMessageView[];
  unread: number;
}

/** A team conversation in the administrators' list: its account, its last message, and the account's messages no administrator has read. */
export interface TeamConversationSummaryView {
  id: string;
  accountId: string;
  lastMessage: { text: string; fromTeam: boolean; sentAt: string };
  unread: number;
}
