# Monthly property cash reports

Furnished property cards open a private, month-specific worksheet. Financial reports require the owner session; inspector accounts cannot access them. Calendar feeds contain stay dates, not verified collections or payout values.

## Income ledger

Record actual payments and refunds individually, with their dates, channels, references, counterparty and notes. A payment adds cash; a refund subtracts cash. Only record a separately paid refund when it has not already been deducted from the recorded net payout. Channel fees and refunds deducted from net rental collections must not be entered again as cash costs.

Each payment or refund has a separate allocation to income earned or reversed in this report month. Enter zero when it belongs to another period; blank means the allocation is not yet known. An earned-income-only entry records a signed recognition amount without adding cash. Use it for earnings not already allocated through another ledger row. This keeps advance collections, late payouts and uncollected earnings distinct.

The application and PostgreSQL derive both income totals from the ledger and reject inconsistent submitted summaries. An empty ledger remains unknown until the income review explicitly confirms no activity. Missing allocations never become zero.

## Costs, obligations and reserves

Cash cost lines distinguish the charge amount, cash paid during this period, and the unpaid balance still required. These are separate facts: an earlier-period payment must not become a new cash outflow or false arrear. Include mortgage/debt payments, HOA, property taxes, insurance, licenses and other required commitments.

Source records are references until adopted into the worksheet. A bill amount, completed service or completed renewal does not prove cash payment. Confirmed invoice payments use their actual payment dates. Prior unpaid and unresolved balances remain visible for review; unknown historical payment status does not prove debt. The same source record cannot be counted twice in a report. Different source types may describe the same charge, so their relationship must also be checked.

Annual plans suggest a reserve target using known direct-payment rates. A suggestion is neither a bill nor an actual transfer. Escrow-funded and quoted amounts are excluded from that separate suggestion. Reserve funding, reserve withdrawals and the remaining funding shortfall are distinct fields.

Owner funding includes direct owner-paid property bills when the matching expense is also recorded. Those offsetting entries preserve the property bank reconciliation while showing the owner's support. Reserve-paid bills are recorded similarly. Owner funding and reserve withdrawals are not rental income.

## Cash bridge and completeness

Calculations use integer cents:

- Closing unrestricted cash = opening cash + net rental collections + owner contributions + reserve withdrawals - cash costs paid - reserve funding - owner distributions already paid.
- Cash after recorded obligations = closing unrestricted cash - unpaid amounts required - remaining reserve target - operating cash buffer.
- Additional owner cash required = the negative cash position, floored at zero.
- Total owner support = contributions already made + the remaining calculated funding gap.

These positions can be provisional. A potential additional distribution is shown only after every required figure is known, coverage and bank review checks are complete, the reported closing cash reconciles exactly, reserves are not overdrawn and the report covers a closed month. The amount concerns recorded obligations and is not rental profit or a coordinator commission calculation. Months without reports stay unknown in the owner-support history.

## Saved PDF revisions

Saving serializes changes for a property/month, checks the previously loaded timestamp and appends an immutable revision. The revision freezes report entries, source references, property labels and the assessment date. PDF requests specify an exact revision and remain authenticated, private and uncached. Refreshing source records does not rewrite a saved report. Future calculation changes must preserve the interpretation of existing saved revisions or explicitly version the calculation basis.

Unknowns and review gaps remain visible in exported PDFs. No messages are sent and no money is moved by recording or exporting a report.
