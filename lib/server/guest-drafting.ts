import type { CommunicationDraft, GuestClarificationAnswer } from "../communications-types";
import { HttpError, text } from "./http";

export const clarificationContext = (answers: GuestClarificationAnswer[]) => answers.map(({ question, answer }) => `Question: ${question}\nAnswer: ${answer}`).join("\n\n");

export function guestContextWithAnswers(context: string, answers: GuestClarificationAnswer[]) {
  const combined = [context, answers.length ? `Operator clarification answers:\n${clarificationContext(answers)}` : ""].filter(Boolean).join("\n\n");
  return text(combined, "combined case context and clarification answers (up to 8,000 characters)", 8000);
}

export function guestClarificationAnswers(value: unknown): GuestClarificationAnswer[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 12) throw new HttpError(400, "Answer up to 12 clarification questions.");
  const answers = value.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).some(key => !["question", "answer"].includes(key))) throw new HttpError(400, "Use a question and answer for each clarification.");
    return { question: text(row.question, "clarification question", 600, true), answer: text(row.answer, "clarification answer", 1500, true) };
  });
  if (new Set(answers.map(row => row.question)).size !== answers.length) throw new HttpError(400, "Keep one answer for each clarification question.");
  if (clarificationContext(answers).length > 3500) throw new HttpError(400, "Keep the combined clarification questions and answers under 3,500 characters.");
  return answers;
}

// The preflight receives no body field and runs before the writer. Neither a
// partial draft nor its history row is exposed while a blocking fact is missing.
export async function completeGuestDraft<T>(operations: {
  check: () => Promise<string[]>;
  write: () => Promise<CommunicationDraft>;
  save: (draft: CommunicationDraft) => Promise<T>;
}): Promise<{ status: "needs_clarification"; questions: string[] } | { status: "ready"; draft: CommunicationDraft; guest_draft: T }> {
  const questions = await operations.check();
  if (questions.length) return { status: "needs_clarification", questions };
  const draft = await operations.write();
  // Defensive second gate: if writing discovers another essential omission,
  // discard the generated text and ask first rather than saving an unsafe reply.
  if (draft.questions.length) return { status: "needs_clarification", questions: draft.questions };
  return { status: "ready", draft, guest_draft: await operations.save(draft) };
}
