Blue Agate absence policy update (19 Nov 2026)

Policy implemented in both process-daily-absences.js and scripts/process-daily-absences.js:
- The club does not use attendance check-in as the source of subscription-day deductions.
- Friday and recorded club closure handling remain as in the previous implementation.
- An ordinary scheduled day with no approved absence request deducts one subscription day, regardless of whether the member attended.
- A pending absence request pauses processing from that date onward for that member until an administrator approves or rejects it.
- An approved absence request consumes one base allowance day (up to 7) first, then an administrative extra allowance day, and only after both are exhausted deducts one subscription day.
- A rejected request is treated as an ordinary scheduled day and deducts one subscription day.
- The daily processor marks approved requests as balanceApplied in the same Firestore transaction as the member balance update to prevent duplicate deductions.
- Extra allowance is stored in graceAbsenceExtraDaysRemaining and is not reset when the base monthly cycle renews.

Admin request review:
- Approval no longer reads attendance documents or applies a conflicting same-day-only deduction.
- Approval applies the base/extra allowance immediately in a Firestore transaction. When an allowance day is used, the same transaction extends endDate by one day and records the adjustment.
- If both allowance balances are exhausted, the approved day is charged to attendanceDaysRemaining without extending endDate.
- Requests for already-processed dates are rejected to avoid retroactive double accounting.
- The daily processor re-reads request documents in its transaction and acts as a fallback for approved requests not already applied; it does not apply an already-applied request twice.

Member request form:
- Does not use attendance documents to determine whether a date is available.
- The request limit includes the member's extra allowance.

IMPORTANT:
- This package does not migrate or restore existing member balances.
- This package does not yet include the requested admin UI for arbitrary restoration, granting extra days, or archive/restore controls. The extra allowance field is supported by the processing engine, but must be granted through a properly secured admin interface before use.
- Firestore rules and live Firebase behavior have not been deployed or tested. Review rules and test on a separate Firebase project before production deployment.
- Do not upload this package to production until a test project verifies pending/approved/rejected flows, month rollover, extra allowance, club closure, Friday, and idempotency.


Follow-up correction (8 Dec 2026):
- An approved absence that consumes a base (up to 7 per subscription cycle) or extra absence allowance now extends member endDate by exactly one calendar day.
- The extension is applied atomically with balanceApplied in the admin approval transaction; the daily processor applies the same rule only for approved requests not already applied.
- A request that exhausts both absence balances is charged to attendanceDaysRemaining and does not extend endDate.
- Manual admin-recorded absence follows the same compensation rule.
- Deterministic subscription adjustment records use absence_YYYY-MM-DD to support audit and idempotency.
- Existing previously approved requests are not backfilled automatically; review them separately before any data correction.
- Firestore live behavior, GitHub Actions secrets, and production deployment have not been tested from this package.
