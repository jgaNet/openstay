import { AllotmentView } from '@Contexts/Hotels/Domain/Allotment/ReadModels';

/** What the reader of an allotment reads. Never an aggregate. */
export interface IAllotmentQueries {
  findView(id: string): Promise<AllotmentView | null>;
}
