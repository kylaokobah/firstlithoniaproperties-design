# Annual property insurance checks

Open All Properties → Insurance to establish a policy record, confirm its actual term and renewal dates, and review annual premiums. Drafts may contain unknown dates and amounts. Unknown information is never converted to a zero premium or an invented renewal deadline.

Canceled, non-renewed, lapsed, and expired policy records remain urgent until verified current coverage or a separately verified replacement is recorded. Historical policy status alone does not establish whether other coverage exists. An owner acknowledgment of a price increase does not resolve a coverage problem.

## Completing the annual check

The review requires the insurer, policy number, actual coverage dates and renewal date, previous and current annual premiums, reviewer/date, and an evidence reference. Confirm current active coverage, check cancellation/non-renewal notices and insurer requirements, verify the dates, and compare the actual annual premiums. Calendar entries, paid invoices, mortgage escrow, an active annual cost plan, and the existing Taxes & renewals completion action do not verify coverage.

Compare annual premiums on the same basis. Monthly installments and quotes are not verified annual premiums. Missing comparison amounts keep the check incomplete. All positive increases are flagged, including a one-cent increase; a zero baseline has a dollar change but no meaningful percentage change.

Saved draft comparisons are provisional and may be corrected before verification. Completed reviews retain their policy and premium snapshot. A verified premium increase stays visible until the owner acknowledges that specific review. A later verified increase creates a separate flag. Acknowledgment records who saw it and when; it does not approve insurance purchase, payment, or any other financial action.

## Scheduling and notifications

Renewal attention is calculated from the confirmed renewal date, with 60-, 30-, and 7-day lead windows. Annual checks also become due one calendar year after the last completed check, even on a multi-year policy; leap-day anniversaries clamp to the final valid day of February. A new annual check uses the last verified annual premium as its comparison baseline. A same-term correction before that anniversary retains the original verified comparison baseline. Missing dates remain setup tasks. Renewed terms must be entered from actual insurer records, rather than automatically assuming next year's coverage exists. Dashboard alerts do not send email; email delivery remains a separate, unconfigured connection.

Policy records and review history use owner-authorized workspace-scoped endpoints. Database migration 018 and the accompanying runtime grants are required. Runtime writes use transactional functions; immutable review snapshots and acknowledgment guards must remain enforced in PostgreSQL.
