import { create } from 'zustand';

/**
 * What a page's copy buttons last put on the clipboard, said to a screen reader by the page's one live region (« Copié : … »):
 * every button of the page says it there.
 */
type CopiedState = {
  said: string;
  say(text: string): void;
};

export const useCopied = create<CopiedState>(set => ({
  said: '',
  say: text => set({ said: text }),
}));
