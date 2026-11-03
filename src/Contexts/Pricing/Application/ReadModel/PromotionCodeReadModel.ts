/** A promotion code as its host reads it: its text in capitals, its percentage, its uses and how many are left. */
export interface PromotionCodeReadModel {
  id: string;
  code: string;
  percent: number;
  uses: number;
  usesLeft: number;
}
