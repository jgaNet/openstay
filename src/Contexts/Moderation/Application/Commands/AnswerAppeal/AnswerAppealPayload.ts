/**
 * Answers an appeal: the report the decision closed, and the administrator's note, sent to the person concerned and to the reporters'
 * record. `approvalId` is the administrator's approval of this very answer (ADR 100, ADR 117), which a channel that requires one sends.
 */
export interface AnswerAppealPayload {
  reportId: string;
  note: string;
  approvalId?: string;
}
