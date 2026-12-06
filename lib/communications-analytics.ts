import type { SalesContact, SalesMessage, SalesReply } from "./communications-types";

export type OutreachMetrics = {
  contacts: number; messages: number; human_replies: number; positive_replies: number;
  opportunities: number; manual_contacts: number; delivered_contacts: number; bounced_contacts: number;
  reply_rate: number | null; positive_rate: number | null; opportunity_rate: number | null;
  first_sent_at: string | null; last_sent_at: string | null;
};

/** Counts contacts once. A logged send is not evidence of provider delivery. */
export function outreachMetrics(messages: SalesMessage[], replies: SalesReply[], contacts: SalesContact[]): OutreachMetrics {
  // A later contact-status change must not erase historical sends or replies.
  const sent = messages.filter((message) => ["sent", "sent_manual"].includes(message.status) && message.sent_at);
  const messageById = new Map(sent.map((message) => [message.id, message]));
  const reached = new Set(sent.map((message) => message.contact_id));
  const human = new Set<string>(); const positive = new Set<string>(); const opportunities = new Set<string>();
  for (const reply of replies) {
    const message = messageById.get(reply.message_id);
    if (!message || message.contact_id !== reply.contact_id || !message.sent_at || Date.parse(reply.received_at) < Date.parse(message.sent_at)) continue;
    if (reply.classification !== "out_of_office") human.add(reply.contact_id);
    if (["positive", "qualified"].includes(reply.classification)) positive.add(reply.contact_id);
    if (reply.classification === "qualified") opportunities.add(reply.contact_id);
  }
  const dates = sent.map((message) => message.sent_at!).sort();
  const rate = (count: number) => reached.size ? count / reached.size * 100 : null;
  return {
    contacts: reached.size, messages: sent.length, human_replies: human.size, positive_replies: positive.size, opportunities: opportunities.size,
    manual_contacts: new Set(sent.filter((message) => message.delivery_method === "manual" || message.status === "sent_manual").map((message) => message.contact_id)).size,
    delivered_contacts: new Set(sent.filter((message) => message.delivered_at).map((message) => message.contact_id)).size,
    bounced_contacts: contacts.filter((contact) => reached.has(contact.id) && contact.status === "bounced").length,
    reply_rate: rate(human.size), positive_rate: rate(positive.size), opportunity_rate: rate(opportunities.size),
    first_sent_at: dates[0] ?? null, last_sent_at: dates.at(-1) ?? null,
  };
}

export function outreachPerformanceRows(messages: SalesMessage[], replies: SalesReply[], contacts: SalesContact[]) {
  const groups = new Map<string, SalesMessage[]>();
  for (const message of messages) {
    if (!["sent", "sent_manual"].includes(message.status) || !message.sent_at) continue;
    const key = `${message.template_id}:${message.template_version}`;
    const group = groups.get(key);
    if (group) group.push(message); else groups.set(key, [message]);
  }
  return [...groups.entries()].map(([key, rows]) => ({
    key, template_id: rows[0].template_id, version: rows[0].template_version,
    name: rows[0].template_name, ...outreachMetrics(rows, replies, contacts),
  })).sort((a, b) => b.contacts - a.contacts || a.name.localeCompare(b.name));
}

export const outreachPercent = (value: number | null) => value === null ? "—" : `${value.toFixed(1)}%`;
