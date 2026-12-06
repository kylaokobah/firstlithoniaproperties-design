import { HttpError } from "./http";

export function utilityRecipients(input: Record<string, unknown>): string[] {
  if (Object.keys(input).some((key) => key !== "recipients") || !Array.isArray(input.recipients) || input.recipients.length > 20)
    throw new HttpError(400, "Enter up to 20 reminder email addresses.");
  const emails: string[] = [];
  for (const recipient of input.recipients) {
    if (typeof recipient !== "string" || recipient.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(recipient.trim()))
      throw new HttpError(400, "Enter a valid email address on each line.");
    const value = recipient.trim().toLowerCase();
    if (!emails.includes(value)) emails.push(value);
  }
  return emails;
}
