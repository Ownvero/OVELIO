# A25 estimates, quotations and invoices

On an open sales deal, open **Products & proposals → Estimates and price revisions**. Save or discard any pending deal line edits first. Only users who can edit the deal and associated CRM records can use its estimates. Administrators retain the workspace permission defined by CRM.

1. Choose **New estimate**. Set the title, validity date and scope. Start with saved deal lines or choose a product. Catalogue items use the billing cycle and price listed for the deal currency. If a product has changed, add it again. Use a discount or a custom line for negotiated pricing.
2. Save the estimate. Its priced lines, scope, totals and validity are captured in a numbered version. Compare earlier versions and use **Revise estimate** or **Use this version** to save a new one. These are internal estimates. They do not update deal value, publish a link, contact a customer or issue a charge.
3. Choose **Convert to quotation** on the latest valid version and confirm the total. One draft quotation is created. Review the recipient, terms and deposit in the proposal editor. Further changes to the quotation leave the original estimate intact. To retire a converted draft, withdraw it.
4. Use the existing proposal workflow to send a link, obtain typed acceptance and collect full payment or a deposit. Issue any remaining balance from the accepted quotation. The system locks the quotation while calculating the unbilled amount.

One estimate may remain open per deal. Archive an obsolete one before starting another. A changed customer requires a new revision. A changed currency requires a new estimate. Expiry is checked against UTC. A revision conflict requires a reload and a review of the latest version. Conversion retries return the existing quote ID.

Migration 115 adds the estimate register and revision history without modifying prior sales documents. A25-01 and A25-02 in [the revenue suite](../../test/unit/rev-revenue.test.ts) ran on a private PostgreSQL 17.12 cluster with synthetic preview users. The tests covered a price in a second currency, revision conflicts, repeated conversion, a signed proposal, a deposit, competing balance requests and access denial. [A25-03](../../test/e2e/preview/o3b-estimates.spec.ts) covers the browser flow. Consult the integrated run for its outcome. External email and payment acceptance are separate gates.
