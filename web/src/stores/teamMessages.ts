import { create } from 'zustand';

/**
 * The administrators' team messages page (admin/messages): which conversation is open (the URL's #<id>), and when the list of
 * conversations and the open one are to be read again — after a message is sent, a conversation is marked read, or the hash
 * changes. The composer, the list and the thread share it.
 */
type TeamMessagesState = {
  openId: string | null;
  listRound: number;
  threadRound: number;
  /** The conversation the URL names now: the list is read again, and that conversation opened (or the pane closed). */
  route(id: string | null): void;
  reloadList(): void;
  reloadThread(): void;
};

export const useTeamMessages = create<TeamMessagesState>(set => ({
  openId: null,
  listRound: 0,
  threadRound: 0,
  route: id => set(state => ({ openId: id, listRound: state.listRound + 1, threadRound: state.threadRound + 1 })),
  reloadList: () => set(state => ({ listRound: state.listRound + 1 })),
  reloadThread: () => set(state => ({ threadRound: state.threadRound + 1 })),
}));
