import "server-only";
import { generateText, Output } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { HttpError } from "./http";
import { communicationAIInstructions } from "../communication-prompts";
import { communicationGenerationError } from "../communication-ai-errors";

const draftSchema = z.object({
  subject: z.string().max(200), body: z.string().min(1).max(10000),
  checks: z.array(z.string().max(600)).max(12), questions: z.array(z.string().max(600)).max(12),
  recommended_action: z.string().max(1200),
});
const questionsSchema = z.object({ questions: z.array(z.string().trim().min(1).max(600)).max(8) });
export function communicationModel() { return process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5"; }
export async function generateCommunicationDraft(prompt: string, abortSignal = AbortSignal.timeout(45000)) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new HttpError(503, "Connect Claude in Communications settings first. Add ANTHROPIC_API_KEY privately in Vercel, then redeploy.");
  try {
    const provider = createAnthropic({ apiKey });
    const { output } = await generateText({ model: provider(communicationModel()), instructions: communicationAIInstructions, prompt, output: Output.object({ schema: draftSchema }), maxOutputTokens: 3000, maxRetries: 1, abortSignal });
    return draftSchema.parse(output);
  } catch (error) {
    throw communicationGenerationError(error);
  }
}

export async function generateGuestQuestions(prompt: string, abortSignal: AbortSignal) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new HttpError(503, "Connect Claude in Communications settings first. Add ANTHROPIC_API_KEY privately in Vercel, then redeploy.");
  try {
    const provider = createAnthropic({ apiKey });
    const { output } = await generateText({ model: provider(communicationModel()), instructions: `${communicationAIInstructions}\nFor this preflight only, assess missing essential facts and ask the operator concise questions. Do not compose any outgoing message, review, subject or response body. Return only the questions schema.`, prompt, output: Output.object({ schema: questionsSchema }), maxOutputTokens: 1800, maxRetries: 1, abortSignal });
    return questionsSchema.parse(output).questions;
  } catch (error) {
    throw communicationGenerationError(error);
  }
}
