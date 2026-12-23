import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError, RetryError } from "ai";
import { HttpError } from "./server/http";

// SDK errors can contain prompts, credentials, response bodies and private case
// details. Classify them locally and expose only these fixed messages.
export function communicationGenerationError(error: unknown): HttpError {
  if (RetryError.isInstance(error)) return communicationGenerationError(error.lastError);
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 401) return new HttpError(503, "Claude rejected the API key. Ask the owner to update the Production key in Vercel and redeploy, then try again. Your saved drafts are unchanged.");
    if (status === 403) return new HttpError(503, "This Claude API account is not permitted to use the selected model. Ask the owner to check model access in connection settings. Your saved drafts are unchanged.");
    if (status === 404) return new HttpError(503, "The selected Claude model is unavailable to this API account. Ask the owner to check ANTHROPIC_MODEL in Vercel and redeploy. Your saved drafts are unchanged.");
    if (status === 400 && /credit balance|insufficient credits?|spend limit|usage limit|billing/i.test(error.message)) return new HttpError(503, "Claude’s API account has no available credits or has reached its spending limit. The owner needs to review Claude API billing before drafting can resume. Your saved drafts are unchanged.");
    if (status === 429) return new HttpError(503, "Claude is temporarily rate limited. Wait a moment and try again. Your saved drafts are unchanged.");
    if (status === undefined || status >= 500) return new HttpError(503, "Claude could not be reached or is temporarily unavailable. Try again shortly. Your saved drafts are unchanged.");
    return new HttpError(502, "Claude rejected the drafting request. The owner may need to review the selected model and connection settings. Your saved drafts are unchanged.");
  }
  if (NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error)) return new HttpError(502, "Claude returned an incomplete draft. Try again with a shorter message or clearer verified facts. Your saved drafts are unchanged.");
  if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) return new HttpError(504, "Claude took too long to respond. Try again; your message and saved drafts are unchanged.");
  return new HttpError(502, "Claude could not complete this draft. Try again, or ask the owner to review connection settings if it continues. Your saved drafts are unchanged.");
}
