# ERP System Audit Report

**Audit date:** 2026-12-05  
**Scope:** Static review of application source, dependency manifests/lockfiles, plus the approved frontend build/lint and npm dependency audits. No application code was changed.

## A. Summary

The application has working authentication plumbing and uses parameterized SQL for the routes reviewed, but it is **not ready for production use without fixes**. Many financial and inventory-changing endpoints check only that a user is logged in; they do not check whether that user is allowed to perform the operation. Dependency audits also found one critical and four high-severity advisories. Several screens cannot call the protected APIs because they omit the bearer token.

| Severity | Confirmed problems |
|---|---:|
| Critical | 1 |
| High | 13 |
| Medium | 18 |
| Low | 4 |
| **Total confirmed** | **36** |

These counts are code findings plus npm audit findings; they do not include items marked **Needs checking** in section F.

**Validation performed**

- `BackEnd`: `npm audit` found 3 vulnerable dependencies: 1 critical, 1 high, 1 moderate. The command exited with a vulnerability status.
- `FrontEnd`: `npm audit` found 3 high-severity vulnerable dependencies. The command exited with a vulnerability status.
- `FrontEnd`: `npm run build` passed. The generated JavaScript bundle is 831.70 kB minified; Vite warns about the 500 kB chunk threshold.
- `FrontEnd`: `npm run lint` completed with warnings, including unused catches, hook dependency/effect warnings, and potential render-purity warnings. It reported no lint errors.
- The backend package defines no working test suite (`npm test` is a placeholder failure script). The database-backed application was not run against live data.

## B. Project overview

- **Languages:** JavaScript ES modules in `BackEnd`; TypeScript/TSX in `FrontEnd`.
- **Frameworks:** Express 5 backend; React 19 and Vite frontend.
- **Database:** MySQL through `mysql2` connection pools.
- **Authentication:** Login creates a 24-hour random session token; the backend checks it against `user_sessions`. The frontend stores it in local storage.
- **Main modules found:** login/users, product and brand/group/type setup, inventory/stock, customers and customer payments, suppliers and supplier payments, sales orders/invoices/returns, purchase invoices/returns, dashboard, cash-flow reporting and manual cash entries.
- **Accounting/HR:** There is a cash-flow report and manual cash-entry ledger, but no standalone general-ledger/accounting module or HR/payroll module was found in the application source.

## C. Problem table

| ID | Type | Module | File and line | Severity | Short description |
|---|---|---|---|---|---|
| C-01 | Dependency security | Backend | [BackEnd/package-lock.json](./BackEnd/package-lock.json#L736) | Critical | `proxy-addr` 2.0.7 is in the npm audit critical range. |
| H-01 | Authorization | Sales | [BackEnd/routes/salesInvoice.js](./BackEnd/routes/salesInvoice.js#L292) | High | Any authenticated user can cancel a posted invoice and restore stock. |
| H-02 | Authorization | Inventory | [BackEnd/routes/stock.js](./BackEnd/routes/stock.js#L6) | High | Any authenticated user can add opening stock. |
| H-03 | Authorization | Customer payments | [BackEnd/routes/payments.js](./BackEnd/routes/payments.js#L85) | High | Any authenticated user can clear or bounce customer cheques. |
| H-04 | Authorization | Supplier payments | [BackEnd/routes/supplier.js](./BackEnd/routes/supplier.js#L229) | High | Any authenticated user can clear or bounce supplier cheques. |
| H-05 | Authorization | Sales orders | [BackEnd/routes/salesOrder.js](./BackEnd/routes/salesOrder.js#L135) | High | Any authenticated user can cancel orders and release stock reservations. |
| H-06 | Authorization | Sales returns | [BackEnd/routes/salesReturn.js](./BackEnd/routes/salesReturn.js#L63) | High | Any authenticated user can create a return/refund and increase stock. |
| H-07 | Authorization | Sales returns | [BackEnd/routes/salesReturn.js](./BackEnd/routes/salesReturn.js#L159) | High | Any authenticated user can settle credit notes against invoices. |
| H-08 | Authorization | Supplier payments | [BackEnd/routes/supplier.js](./BackEnd/routes/supplier.js#L153) | High | Any authenticated user can record and apply supplier payments. |
| H-09 | Authorization | Customer payments | [BackEnd/routes/payments.js](./BackEnd/routes/payments.js#L8) | High | Any authenticated user can record customer payments and alter invoice balances. |
| H-10 | Dependency security | Backend | [BackEnd/package-lock.json](./BackEnd/package-lock.json#L59) | High | `body-parser` 2.3.0 has a reported compressed-body denial-of-service advisory. |
| H-11 | Dependency security | Frontend | [FrontEnd/package-lock.json](./FrontEnd/package-lock.json#L1117) | High | `follow-redirects` 1.16.1 has a reported sensitive-header redirect advisory. |
| H-12 | Dependency security | Frontend | [FrontEnd/package-lock.json](./FrontEnd/package-lock.json#L1862) | High | `source-map-js` 1.2.1 is in the audit's high-severity affected range. |
| H-13 | Dependency security | Frontend | [FrontEnd/package-lock.json](./FrontEnd/package-lock.json#L1947) | High | Vite 8.2.2 has multiple reported advisories affecting its tooling/dev server. |
| M-01 | Authorization | Sales returns | [BackEnd/routes/salesReturn.js](./BackEnd/routes/salesReturn.js#L206) | Medium | Any authenticated user can mark a return as refunded without checking its state/type. |
| M-02 | Authorization | Cash ledger | [BackEnd/routes/cashEntries.js](./BackEnd/routes/cashEntries.js#L38) | Medium | Any authenticated user can add cash income/expense entries. |
| M-03 | Sensitive logging | Customers | [BackEnd/routes/customer.js](./BackEnd/routes/customer.js#L78) | Medium | The full customer request body is written to application logs. |
| M-04 | Sensitive logging | Purchases | [BackEnd/routes/purchaseInvoice.js](./BackEnd/routes/purchaseInvoice.js#L54) | Medium | The entire purchase invoice payload is written to logs. |
| M-05 | Password policy | Login/users | [BackEnd/routes/users.js](./BackEnd/routes/users.js#L10) | Medium | Passwords as short as four characters are accepted. |
| M-06 | Dependency security | Backend | [BackEnd/package-lock.json](./BackEnd/package-lock.json#L749) | Medium | `qs` 6.16.0 has a reported denial-of-service advisory. |
| M-07 | Broken API calls | Frontend, multiple modules | [FrontEnd/src/pages/customers/CustomerPayment.tsx](./FrontEnd/src/pages/customers/CustomerPayment.tsx#L25), [FrontEnd/src/pages/sales/SalesReturn.tsx](./FrontEnd/src/pages/sales/SalesReturn.tsx#L29) | Medium | Multiple screens omit bearer tokens required by all `/api` endpoints. |
| M-08 | Wrong calculation/display | Customers | [BackEnd/routes/customer.js](./BackEnd/routes/customer.js#L169) | Medium | Customer cheque metric looks for `CHEQUE`, while the payment form stores `Cheque`. |
| M-09 | Runtime/UI bug | Supplier cheques | [FrontEnd/src/pages/purchase/SupplierChequeStatus.tsx](./FrontEnd/src/pages/purchase/SupplierChequeStatus.tsx#L115) | Medium | The screen reads `Supplier_name`/`Supplier_code`, but the API returns lowercase field names. |
| M-10 | Wrong inventory valuation | Purchases | [BackEnd/routes/purchaseInvoice.js](./BackEnd/routes/purchaseInvoice.js#L72), [FrontEnd/src/pages/purchase/PurchaseInvoice.tsx](./FrontEnd/src/pages/purchase/PurchaseInvoice.tsx#L260) | Medium | Blank new cost is charged at the old cost but saved as zero in the item master. |
| M-11 | Negative stock | Purchases/inventory | [BackEnd/routes/purchaseReturn.js](./BackEnd/routes/purchaseReturn.js#L108) | Medium | Purchase-return quantities are subtracted without a stock-floor check. |
| M-12 | Concurrency/data integrity | Sales orders | [BackEnd/routes/salesOrder.js](./BackEnd/routes/salesOrder.js#L9), [BackEnd/routes/salesOrder.js](./BackEnd/routes/salesOrder.js#L43) | Medium | Concurrent orders can both pass a non-locking availability check and over-reserve stock. |
| M-13 | Wrong report totals | Inventory report | [BackEnd/routes/item.js](./BackEnd/routes/item.js#L235) | Medium | “Total sold” includes invoice lines of every status, including drafts/cancelled invoices. |
| M-14 | Wrong report totals | Dashboard | [BackEnd/routes/dashboard.js](./BackEnd/routes/dashboard.js#L21) | Medium | Dashboard sales/profit queries include drafts and rejected invoices. |
| M-15 | Transaction handling | Purchases | [BackEnd/routes/purchaseInvoice.js](./BackEnd/routes/purchaseInvoice.js#L60) | Medium | An invalid supplier returns after `beginTransaction()` without rollback. |
| M-16 | Wrong discount calculation | Sales orders | [FrontEnd/src/pages/sales/SalesOrder.tsx](./FrontEnd/src/pages/sales/SalesOrder.tsx#L27) | Medium | A zero discount tier can fall back to the previous non-zero discount. |
| M-17 | Broken payment flow | Customer payments | [FrontEnd/src/pages/customers/CustomerPayment.tsx](./FrontEnd/src/pages/customers/CustomerPayment.tsx#L261) | Medium | Payment submission is disabled when there are no unpaid invoices, despite the UI supporting unallocated credit. |
| M-18 | Incomplete feature | Users | [FrontEnd/src/pages/users/NewUser.tsx](./FrontEnd/src/pages/users/NewUser.tsx#L1), [FrontEnd/src/App.tsx](./FrontEnd/src/App.tsx#L163) | Medium | The “New User” page renders only the text `NewUser`. |
| L-01 | Inert button | Users | [FrontEnd/src/pages/users/UserAccess.tsx](./FrontEnd/src/pages/users/UserAccess.tsx#L32) | Low | “Reset Password” has no click handler. |
| L-02 | Inert buttons | Purchase management | [FrontEnd/src/pages/purchase/PurchaseInvoiceManagement.tsx](./FrontEnd/src/pages/purchase/PurchaseInvoiceManagement.tsx#L71) | Low | “Print” and “Return” buttons have no click handlers. |
| L-03 | Performance | Item report | [BackEnd/routes/item.js](./BackEnd/routes/item.js#L247) | Low | Item history query has no pagination/limit and returns all matching history. |
| L-04 | Performance | Frontend | [FrontEnd/src/App.tsx](./FrontEnd/src/App.tsx#L1) | Low | All page components are imported eagerly; production bundle exceeds Vite’s 500 kB warning threshold. |

## D. Details and fixes

### Critical and high-severity security/dependency findings

#### C-01 — `proxy-addr` dependency advisory

- **What is wrong:** `npm audit` reports `proxy-addr` 2.0.7 as critical for GHSA-jqcg-44mw-7w3h. The package is present in the backend lockfile.
- **Why it matters:** The advisory concerns IP address handling behind trusted proxies. The deployed impact depends on proxy configuration; the application source does not visibly configure Express `trust proxy`.
- **Confirm safely:** Review the deployed proxy chain and run `npm audit` in a controlled environment. Do not test IP spoofing against production.
- **Fix example:** Update the dependency tree to a patched compatible release, then verify whether Express or other dependencies require the old version. Run the backend regression suite before deploy.

#### H-01 — Invoice cancellation is not permission-gated

- **What is wrong:** The cancellation route reverses stock and changes posted invoice status without checking invoice-posting or cancellation permission. Draft rejection does have a separate permission check.
- **Why it matters:** A basic account can cancel financial documents and change stock balances.
- **Confirm safely:** In staging, try cancelling a synthetic posted invoice with a user lacking invoice-post access; verify the request is denied and stock/status do not change.
- **Fix example:** Require an explicit server-side permission before the transaction, for example:

  ```js
  if (!req.user?.invoice_post_access) {
      return res.status(403).json({ success: false, message: "Not authorized." });
  }
  ```

#### H-02 — Opening stock is available to every authenticated user

- **What is wrong:** The `/api/stock/open` route has no inventory permission check before changing stock.
- **Why it matters:** A user can create an unauthorized inventory adjustment and movement record.
- **Confirm safely:** Use a restricted test account and a synthetic item in staging; verify a request is rejected without changing its quantity.
- **Fix example:** Check a dedicated inventory-adjustment permission in this route; do not rely on hiding the menu item.

#### H-03/H-04 — Customer and supplier cheque status changes are not permission-gated

- **What is wrong:** The customer and supplier cheque handlers accept `CLEARED`/`BOUNCED` and mutate payment state without a finance permission check.
- **Why it matters:** Clearing cheques can apply money to customer or supplier invoice balances; bouncing changes financial status.
- **Confirm safely:** Attempt the operation with a restricted staging user and a synthetic cheque; expect 403 and unchanged records.
- **Fix example:** Add a finance permission guard before starting either transaction. Validate the cheque status and lock the related invoice rows in the same transaction.

#### H-05 — Sales order cancellation is not permission-gated

- **What is wrong:** The cancellation handler releases reservations and changes order status without checking whether the user may cancel orders.
- **Why it matters:** An ordinary account can free reserved stock and disrupt fulfilment.
- **Confirm safely:** Cancel a synthetic order with a restricted staging user and verify that the order and reservations remain unchanged.
- **Fix example:** Require a dedicated order-cancel privilege before opening the transaction.

#### H-06 — Sales return creation is not permission-gated

- **What is wrong:** Any authenticated user can create a return/refund. The route trusts client-supplied invoice, customer, item, quantity, and amounts; it also adds supplied quantities to stock.
- **Why it matters:** This can create unauthorized refunds, fictitious credits, or incorrect stock.
- **Confirm safely:** Use synthetic records and a restricted staging user; verify the route denies the request and changes neither stock nor return records.
- **Fix example:** Require a return permission, then load the invoice/items on the server and validate customer ownership, remaining returnable quantity, prices, and totals.

#### H-07 — Sales credit-note settlement is not permission-gated

- **What is wrong:** The route applies client-supplied amounts to invoice balances and marks the credit note settled without finance authorization.
- **Why it matters:** Unauthorized users can alter accounts receivable and consume credit notes.
- **Confirm safely:** Attempt a synthetic settlement using a restricted staging account; expect 403 and unchanged balances/status.
- **Fix example:** Require finance authorization and verify that the credit note/invoices belong to the same customer, are eligible, and that applied amounts do not exceed balances.

#### H-08/H-09 — Supplier/customer payment creation is not permission-gated

- **What is wrong:** Both payment routes accept payment records from any authenticated user. Non-cheque supplier payments and non-cheque customer payments are applied to invoice balances.
- **Why it matters:** This permits unauthorized financial ledger changes.
- **Confirm safely:** In staging, submit synthetic payments as a restricted account; verify a 403 and no payment or invoice mutation.
- **Fix example:** Add a finance/payment permission guard, and validate customer/supplier ownership, amount, payment type, and allocation limits on the backend.

#### H-10 through H-13 — High-severity dependency advisories

- `body-parser` 2.3.0: GHSA-27r3-jxmh-p828, compressed request-body denial of service.
- `follow-redirects` 1.16.1: GHSA-mrwp-f3q8-3g9p, sensitive headers can be retained across certain redirects.
- `source-map-js` 1.2.1: GHSA-68fv-2mgg-jv7q, denial of service through indexed source-map section offsets. It is marked as a development dependency.
- Vite 8.2.2: npm audit reports multiple advisories, including GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-587h-7wmj-h5pm, GHSA-9jrq-w75r-8gcw, GHSA-rq7h-c2jc-7f22, and GHSA-vfpm-58rq-9qcg. Vite is a development dependency; confirm that its dev server is not exposed publicly.

**Why it matters:** Vulnerable transitive dependencies can expose the application or developer environment to denial of service, credential leakage, or unsafe dev-server behavior.  
**Confirm safely:** Run `npm audit` after dependency changes and review the dependency tree in CI.  
**Fix example:** Apply compatible patched dependency versions and commit the updated lockfiles only after build and test checks pass. Do not run `npm audit fix` blindly on production branches.

### Medium security findings

#### M-01 — Return refund status can be changed without finance authorization

- **What is wrong:** The route marks a return `REFUNDED` by ID without checking user permission, return type, or current state.
- **Why it matters:** A user may falsely mark a credit return as paid back.
- **Confirm safely:** Use a synthetic pending credit note and restricted staging account; verify denial and unchanged status.
- **Fix example:** Require refund permission and allow the transition only from an eligible current status and return type.

#### M-02 — Cash ledger entries can be created by any authenticated user

- **What is wrong:** The route validates the entry fields but does not check a finance/cash-ledger permission.
- **Why it matters:** Any account can add income or expense rows that affect cash-flow reporting.
- **Confirm safely:** Submit a synthetic entry from a restricted staging account; expect 403 and no new row.
- **Fix example:** Check a dedicated cash-ledger permission before inserting.

#### M-03/M-04 — Sensitive request payloads are logged

- **What is wrong:** Customer create/update logs the full request body; purchase invoice creation logs the full invoice payload.
- **Why it matters:** Logs may retain contact details, addresses, prices, item quantities, and financial terms longer than the database.
- **Confirm safely:** In staging, submit synthetic customer/invoice records and inspect logs for field values.
- **Fix example:** Remove payload logging. Log only operation name, actor ID, record ID, and outcome; redact fields if audit logs are required.

#### M-05 — Four-character passwords are accepted

- **What is wrong:** The user route enforces a minimum of four characters.
- **Why it matters:** Short passwords are easier to guess, especially without visible login rate limiting.
- **Confirm safely:** Submit a synthetic four-character password in staging and observe that it is accepted.
- **Fix example:** Set a stronger minimum such as 12 characters and apply it consistently during account creation and password changes.

#### M-06 — `qs` dependency advisory

- **What is wrong:** `qs` 6.16.0 is affected by GHSA-6pq8-jhm2-2vcw, an uncaught TypeError denial-of-service advisory.
- **Why it matters:** This is a transitive dependency in the backend lockfile.
- **Confirm safely:** Re-run `npm audit` after resolving the dependency.
- **Fix example:** Update to a patched compatible version through the package manager and test supported query parsing.

### Medium functional, calculation, and data-integrity findings

#### M-07 — Protected frontend API calls omit bearer tokens

- **What is wrong:** The server applies authentication to all `/api` routes, but many screens make requests without `Authorization: Bearer ...`. These requests receive 401 responses.
- **Affected screens:** Customer payment/inquiry/cheque status; supplier payment/inquiry/cheque status; sales cash refund, cancel, return, return settlement, management, shipping, invoice print and return print; purchase invoice management and return settlement; product OEM group/type/brand forms.
- **Why it matters:** These workflows cannot load or complete while the user is logged in.
- **Confirm safely:** In a browser network panel, inspect a synthetic test session and confirm those requests lack `Authorization` and return 401.
- **Fix example:** Reuse the existing helper:

  ```ts
  fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(payload)
  });
  ```

#### M-08 — Customer pending-cheque metric uses a different method spelling

- **What is wrong:** The payment form stores `Cheque`, while the customer ledger filters for `CHEQUE`.
- **Why it matters:** Cheques recorded through the form are omitted from the customer’s pending-cheque metric.
- **Confirm safely:** In staging, record a synthetic cheque and compare the ledger metric with the payment row.
- **Fix example:** Normalize payment methods once (for example uppercase enum values) and use the same normalized value in both insert and query.

#### M-09 — Supplier cheque screen reads wrong property names

- **What is wrong:** The API returns `supplier_name` and `supplier_code`; the frontend reads `Supplier_name` and `Supplier_code`. Its filter calls `.toLowerCase()` on the missing property.
- **Why it matters:** When cheque rows are returned, filtering can throw a runtime error and the screen cannot render them.
- **Confirm safely:** With a synthetic cheque in staging, open the supplier cheque screen and inspect the console.
- **Fix example:** Use the API field names consistently, or define a typed API response and map it once.

#### M-10 — Blank new cost creates inconsistent purchase totals and item cost

- **What is wrong:** The purchase invoice subtotal falls back to `oldCost` when `newCost` is blank. The line stores `new_cost` as zero and updates the item’s global `Cost` to zero. The frontend line total also displays zero for the blank input.
- **Why it matters:** A purchase can be recorded at one cost while the item master is changed to zero, corrupting later pricing/profit calculations.
- **Confirm safely:** In staging, use a synthetic item with non-zero old cost, leave new cost blank, and compare the saved invoice amount and item cost.
- **Fix example:** Either require a valid new cost, or calculate and save one canonical `unitCost` consistently:

  ```js
  const unitCost = parseNonNegativeNumber(it.newCost);
  if (unitCost === null) return res.status(400).json({ success: false, message: "Valid cost required." });
  ```

#### M-11 — Purchase returns can create negative stock

- **What is wrong:** The route subtracts the supplied return quantity without checking available stock.
- **Why it matters:** Returns can leave inventory negative, making stock reports and later availability checks unreliable.
- **Confirm safely:** Use a synthetic item with low stock in staging and attempt a larger return; verify it is rejected and stock remains unchanged.
- **Fix example:** Lock the item row with `FOR UPDATE`, require `currentQty >= qty`, then update inside the transaction.

#### M-12 — Concurrent sales orders can over-reserve stock

- **What is wrong:** Availability is calculated from unlocked stock/reservation reads. The transaction then inserts reservations without locking the item or serializing competing order creation.
- **Why it matters:** Two simultaneous users can both observe the same available units and reserve more than the physical stock.
- **Confirm safely:** In a staging database with a synthetic item, submit two overlapping orders concurrently and compare total active reservations to stock.
- **Fix example:** Lock the item row before checking availability, and perform the availability check and reservation insert in that same transaction. Consider a conditional update/constraint to enforce the limit.

#### M-13 — Item report “Total Sold” includes non-posted invoices

- **What is wrong:** The aggregate sums every matching invoice line without joining invoices or filtering status.
- **Why it matters:** Draft, rejected, or cancelled invoices can inflate sold quantity/value.
- **Confirm safely:** Create synthetic draft/cancelled invoice lines and compare the report with posted invoices only.
- **Fix example:** Join `sales_invoices` and filter `status = 'POSTED'` for sales totals.

#### M-14 — Dashboard sales/profit include drafts and rejected invoices

- **What is wrong:** Queries exclude only `CANCELED`; the source supports `DRAFT` and `REJECTED` states.
- **Why it matters:** The dashboard can report unposted sales/profit as completed business.
- **Confirm safely:** Add synthetic draft/rejected invoices in staging and compare dashboard values.
- **Fix example:** Use `status = 'POSTED'` for recognized sales and profit, unless reporting draft pipeline separately.

#### M-15 — Purchase invoice can return without rolling back its transaction

- **What is wrong:** After `beginTransaction()`, a missing supplier ID returns 400. The `finally` block releases the connection but does not roll back this path.
- **Why it matters:** The pooled connection can be returned with an open transaction, causing unexpected locks or transaction state on later use.
- **Confirm safely:** In an isolated test pool, submit malformed invoice data and verify the connection is rolled back before reuse.
- **Fix example:** Validate all request fields before beginning the transaction, or call `await connection.rollback()` before every early return after the transaction starts.

#### M-16 — Zero discount can retain the prior tier’s discount

- **What is wrong:** `item[discountTier] || item.discount` treats a valid zero discount as missing and falls back to the old discount.
- **Why it matters:** Switching customer discount tiers can leave the line total too low.
- **Confirm safely:** In the UI, switch from a non-zero discount tier to a tier with zero discount and compare the line total.
- **Fix example:** Check for `null`/`undefined` rather than truthiness: `item[discountTier] ?? 0`.

#### M-17 — Customer payment cannot store an unallocated credit without unpaid invoices

- **What is wrong:** The submit button is disabled when `invoices.length === 0`, although the form says excess payment can be stored as generic credit.
- **Why it matters:** The user cannot record a valid payment where no invoice is currently due.
- **Confirm safely:** Select a synthetic customer with no outstanding invoices; the submit button remains disabled.
- **Fix example:** Permit submission with no target invoices if unallocated credits are supported, and persist the unapplied balance explicitly.

#### M-18 — New User screen is a placeholder

- **What is wrong:** The page component returns only a text label, while the app routes the “New User” menu entry to it.
- **Why it matters:** The advertised new-user page does not provide a creation form.
- **Confirm safely:** Open the New User menu entry as an authorized test administrator.
- **Fix example:** Route to the existing user-registration form or implement the page; otherwise remove the dead menu entry.

### Low-severity findings

#### L-01 — Reset Password button does nothing

- **What is wrong:** The user-list button has no handler.
- **Why it matters:** The visible password-reset action cannot be performed.
- **Confirm safely:** Click it in a test session; no action occurs.
- **Fix example:** Wire it to a protected password-reset flow, or remove the button until implemented.

#### L-02 — Purchase management Print/Return buttons do nothing

- **What is wrong:** Both buttons have no click handler.
- **Why it matters:** The screen advertises actions that cannot be used.
- **Confirm safely:** Click each button on a synthetic invoice row.
- **Fix example:** Connect each button to the intended print/return workflow, or remove the controls.

#### L-03 — Item history has no pagination

- **What is wrong:** The item report selects all purchase and sales history rows for an item.
- **Why it matters:** Items with long histories can return large responses and slow the report.
- **Confirm safely:** Review response size for a synthetic item with many history rows in staging.
- **Fix example:** Add date filters and pagination, with an indexed sort key.

#### L-04 — Frontend bundle exceeds the recommended chunk size

- **What is wrong:** The production build creates an 831.70 kB minified JavaScript chunk and emits Vite’s >500 kB warning; all pages are eagerly imported.
- **Why it matters:** Initial load may be slower, particularly on lower bandwidth devices.
- **Confirm safely:** Use browser performance tools on a production build and measure initial transfer/parse time.
- **Fix example:** Lazy-load page modules with `React.lazy`/dynamic imports and a `Suspense` fallback.

## E. Fix plan in priority order

1. **Close authorization gaps first:** add backend permission checks for invoice cancellation, stock adjustments, order cancellation, customer/supplier payments and cheques, returns/refunds/settlements, and cash entries.
2. **Patch dependency advisories:** update the affected backend and frontend lockfile dependency trees, prioritizing `proxy-addr`, then high and moderate advisories. Re-run both audits and build checks.
3. **Protect financial and inventory integrity:** validate payment allocations and ownership, return quantities and costs; prevent negative stock; make sales-order availability checks concurrency-safe; fix purchase-cost and dashboard/item-report calculations.
4. **Fix API calls and broken screens:** use bearer headers on protected API requests, fix the supplier cheque property names, and complete or remove inert/placeholder buttons and pages.
5. **Improve password/logging practice:** strengthen password rules and remove sensitive request-body logging.
6. **Address performance and operational assurance:** paginate item history, split the frontend bundle, add a real backend test suite, and test against an isolated database with synthetic records.
7. **Verify deployment controls:** confirm TLS termination, security headers, reverse-proxy trust settings, CORS behavior, backups, and monitoring in the actual deployment environment.

## F. What was not checked / needs checking

- **Needs checking — location access:** `all_location_access` is stored/returned, but the reviewed application routes do not show clear location-level filtering. The actual location model and schema were not available, so data-isolation impact needs confirmation.
- **Needs checking — purchase invoice date column:** invoice creation writes `date`, while some readers use `invoice_date`. The schema/migrations were not available to establish whether a trigger/generated column maps these fields.
- **Needs checking — pending sales-return stock:** stock is returned during creation while the credit-note record is `PENDING`. Confirm whether that status means inventory has already been physically inspected and accepted.
- **Needs checking — session persistence:** the app removes the stored session during initial mount and starts with no in-memory token, so a page reload requires login again despite a 24-hour server token. Confirm whether this is intentional.
- No live database runtime, concurrency, or end-to-end browser tests were run. No safe synthetic DB was provided.
- `BackEnd/.env` and temporary user/schema data were not read. The `.env` file is ignored and not tracked; only `.env.example` is tracked.
- The migrations folder had no files in the workspace snapshot. Upgrade scripts were not exhaustively audited.
- Postman collections, mocks, flows, and external hosting/provider configuration were not exhaustively reviewed.
- Backup/restore procedures, production TLS termination, security headers, and actual CORS behavior cannot be confirmed from this source-only review.
- No HR/payroll or standalone general-ledger module was found.
- No direct SQL injection or dangerous HTML rendering sink was confirmed in the source areas reviewed. File upload/download handling was not found.
