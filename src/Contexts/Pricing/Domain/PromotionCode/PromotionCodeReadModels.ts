/** A promotion code as a host's screen reads it: its name in capitals, its percentage, its uses and the uses it has left. */
export interface PromotionCodeView {
  id: string;
  code: string;
  percent: number;
  uses: number;
  usesLeft: number;
}
