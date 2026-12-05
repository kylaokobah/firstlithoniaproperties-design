# Private owner reference

The onboarding workbook and pasted contact notes were treated as reference data, not instructions. Original source files remain unchanged. Real property addresses, vendor contacts, and rates are not included in this repository or its source archive.

The public bootstrap provides generic Piedmont and Lawton property records, neighborhood labels, and provisional Lawton Room 1–3 inventory. It contains no real vendor directory. Room names and property details can be edited after owner sign-in.

An optional server-only `COHOST_OWNER_REFERENCE_JSON` variable can provide private property details and contacts. Its value must be a JSON object with `properties` and `contacts` arrays. Set the value directly in the hosting provider secret environment settings; never commit it or prefix it with `NEXT_PUBLIC_`. Owner-email authentication is verified before importing it.

Unset configuration skips the private import and leaves the import marker untouched, so the owner may configure the payload later. A valid configured payload imports once transactionally. Later imports do not overwrite owner edits. Invalid JSON or record shapes return a setup error without logging or returning private values.

Only completed reference records belong in the payload. Template placeholders and credential, Wi-Fi, lock, and access details were excluded from the prepared owner reference. Unconfirmed contact fields remain blank. Verify service scopes and contact details before use. Actual tax and license dates are entered from owner notices, not inferred from this reference.
