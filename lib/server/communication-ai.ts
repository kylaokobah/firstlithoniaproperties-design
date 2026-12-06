import "server-only";
import { generateText, Output } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { HttpError } from "./http";
import { communicationAIInstructions } from "../communication-prompts";

const draftSchema = z.object({
  subject: z.string().max(200), body: z.string().min(1).max(10000),
  checks: z.array(z.string().max(600)).max(12), questions: z.array(z.string().max(600)).max(12),
  recommended_action: z.string().max(1200),
});
export function communicationModel() { return process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5"; }
export async function generateCommunicationDraft(prompt: string) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new HttpError(503, "Connect Claude in Communications settings first. Add ANTHROPIC_API_KEY privately in Vercel, then redeploy.");
  try {
    const provider = createAnthropic({ apiKey });
    const { output } = await generateText({ model: provider(communicationModel()), instructions: communicationAIInstructions, prompt, output: Output.object({ schema: draftSchema }), maxOutputTokens: 3000, maxRetries: 1, abortSignal: AbortSignal.timeout(45000) });
    return draftSchema.parse(output);
  } catch {
    // Provider responses may contain sensitive request content. Never reflect or log them.
    throw new HttpError(502, "Claude could not complete this draft. Check the API key, model access, and account credits in Vercel, then try again. Your saved data is unchanged.");
  }
}
