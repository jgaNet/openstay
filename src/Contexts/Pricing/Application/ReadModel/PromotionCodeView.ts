/** A promotion code as a host reads it: its spelling in capitals, its percentage, its uses and the uses left. */
export interface PromotionCodeView {
  id: string;
  code: string;
  percent: number;
  uses: number;
  usesLeft: number;
}
