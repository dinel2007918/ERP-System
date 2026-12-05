# ERP System Security Review

**Audit date:** 2026-12-05

**Scope:** Static source review and approved dependency audits. This review did not modify application code.

## Summary

The audit recorded **36 confirmed findings**: 1 Critical, 13 High, 18 Medium, and 4 Low. The most urgent risks are missing server-side permission checks on financial and inventory-changing routes, followed by vulnerable dependencies. The frontend build passed; lint completed with warnings. No live database, production deployment, or backend integration test was run.

The detailed report includes each finding's impact, safe confirmation steps, and remediation examples: [ERP_Audit_Report.md](./ERP_Audit_Report.md).

## Findings

| ID | Type | Module | File and line | Severity | Summary |
|---|---|---|---|---|---|
| C-01 | Dependency security | Backend | [package-lock.json:736](./BackEnd/package-lock.json#L736) | Critical | `proxy-addr` 2.0.7 is in npm audit's critical affected range; deployed impact depends on proxy settings. |
| H-01 | Authorization | Sales | [salesInvoice.js:292](./BackEnd/routes/salesInvoice.js#L292) | High | Any authenticated user can cancel a posted invoice and restore stock. |
| H-02 | Authorization | Inventory | [stock.js:6](./BackEnd/routes/stock.js#L6) | High | Any authenticated user can add opening stock. |
| H-03 | Authorization | Customer payments | [payments.js:85](./BackEnd/routes/payments.js#L85) | High | Any authenticated user can clear or bounce customer cheques. |
| H-04 | Authorization | Supplier payments | [supplier.js:229](./BackEnd/routes/supplier.js#L229) | High | Any authenticated user can clear or bounce supplier cheques. |
| H-05 | Authorization | Sales orders | [salesOrder.js:135](./BackEnd/routes/salesOrder.js#L135) | High | Any authenticated user can cancel orders and release stock reservations. |
| H-06 | Authorization | Sales returns | [salesReturn.js:63](./BackEnd/routes/salesReturn.js#L63) | High | Any authenticated user can create a return/refund and increase stock. |
| H-07 | Authorization | Sales returns | [salesReturn.js:159](./BackEnd/routes/salesReturn.js#L159) | High | Any authenticated user can settle credit notes against invoices. |
| H-08 | Authorization | Supplier payments | [supplier.js:153](./BackEnd/routes/supplier.js#L153) | High | Any authenticated user can record and apply supplier payments. |
| H-09 | Authorization | Customer payments | [payments.js:8](./BackEnd/routes/payments.js#L8) | High | Any authenticated user can record customer payments and alter invoice balances. |
| H-10 | Dependency security | Backend | [package-lock.json:59](./BackEnd/package-lock.json#L59) | High | `body-parser` 2.3.0 has a reported compressed-body denial-of-service advisory. |
| H-11 | Dependency security | Frontend | [package-lock.json:1117](./FrontEnd/package-lock.json#L1117) | High | `follow-redirects` 1.16.1 has a reported sensitive-header redirect advisory. |
| H-12 | Dependency security | Frontend | [package-lock.json:1862](./FrontEnd/package-lock.json#L1862) | High | `source-map-js` 1.2.1 is in npm audit's high-severity affected range. |
| H-13 | Dependency security | Frontend | [package-lock.json:1947](./FrontEnd/package-lock.json#L1947) | High | Vite 8.2.2 has multiple advisories affecting tooling/dev-server use. |
| M-01 | Authorization | Sales returns | [salesReturn.js:206](./BackEnd/routes/salesReturn.js#L206) | Medium | Any authenticated user can mark a return refunded without checking its state or type. |
| M-02 | Authorization | Cash ledger | [cashEntries.js:38](./BackEnd/routes/cashEntries.js#L38) | Medium | Any authenticated user can add cash income/expense entries. |
| M-03 | Sensitive logging | Customers | [customer.js:78](./BackEnd/routes/customer.js#L78) | Medium | The full customer request body is written to application logs. |
| M-04 | Sensitive logging | Purchases | [purchaseInvoice.js:54](./BackEnd/routes/purchaseInvoice.js#L54) | Medium | The full purchase invoice payload is written to logs. |
| M-05 | Password policy | Login/users | [users.js:10](./BackEnd/routes/users.js#L10) | Medium | Passwords as short as four characters are accepted. |
| M-06 | Dependency security | Backend | [package-lock.json:749](./BackEnd/package-lock.json#L749) | Medium | `qs` 6.16.0 has a reported denial-of-service advisory. |
| M-07 | Broken API calls | Frontend, multiple modules | [CustomerPayment.tsx:25](./FrontEnd/src/pages/customers/CustomerPayment.tsx#L25), [SalesReturn.tsx:29](./FrontEnd/src/pages/sales/SalesReturn.tsx#L29) | Medium | Multiple screens omit bearer tokens required by protected API routes. |
| M-08 | Wrong calculation/display | Customers | [customer.js:169](./BackEnd/routes/customer.js#L169) | Medium | Customer cheque metric uses `CHEQUE` while the payment form stores `Cheque`. |
| M-09 | Runtime/UI bug | Supplier cheques | [SupplierChequeStatus.tsx:115](./FrontEnd/src/pages/purchase/SupplierChequeStatus.tsx#L115) | Medium | The screen reads property names that do not match the API response casing. |
| M-10 | Wrong inventory valuation | Purchases | [purchaseInvoice.js:72](./BackEnd/routes/purchaseInvoice.js#L72), [PurchaseInvoice.tsx:260](./FrontEnd/src/pages/purchase/PurchaseInvoice.tsx#L260) | Medium | Blank new cost is charged at the old cost but saved as zero in the item master. |
| M-11 | Negative stock | Purchases/inventory | [purchaseReturn.js:108](./BackEnd/routes/purchaseReturn.js#L108) | Medium | Purchase-return quantities are subtracted without a stock-floor check. |
| M-12 | Concurrency/data integrity | Sales orders | [salesOrder.js:9](./BackEnd/routes/salesOrder.js#L9), [salesOrder.js:43](./BackEnd/routes/salesOrder.js#L43) | Medium | Concurrent orders can both pass an unlocked availability check and over-reserve stock. |
| M-13 | Wrong report totals | Inventory report | [item.js:235](./BackEnd/routes/item.js#L235) | Medium | “Total sold” includes invoice lines of all statuses, including drafts/cancelled invoices. |
| M-14 | Wrong report totals | Dashboard | [dashboard.js:21](./BackEnd/routes/dashboard.js#L21) | Medium | Dashboard sales/profit queries include drafts and rejected invoices. |
| M-15 | Transaction handling | Purchases | [purchaseInvoice.js:60](./BackEnd/routes/purchaseInvoice.js#L60) | Medium | Invalid supplier input can return after transaction start without rollback. |
| M-16 | Wrong discount calculation | Sales orders | [SalesOrder.tsx:27](./FrontEnd/src/pages/sales/SalesOrder.tsx#L27) | Medium | A zero discount tier can fall back to the prior non-zero discount. |
| M-17 | Broken payment flow | Customer payments | [CustomerPayment.tsx:261](./FrontEnd/src/pages/customers/CustomerPayment.tsx#L261) | Medium | Payment submission is disabled when there are no unpaid invoices, despite the unallocated-credit UI. |
| M-18 | Incomplete feature | Users | [NewUser.tsx:1](./FrontEnd/src/pages/users/NewUser.tsx#L1), [App.tsx:163](./FrontEnd/src/App.tsx#L163) | Medium | The New User page renders only a placeholder label. |
| L-01 | Inert button | Users | [UserAccess.tsx:32](./FrontEnd/src/pages/users/UserAccess.tsx#L32) | Low | “Reset Password” has no click handler. |
| L-02 | Inert buttons | Purchase management | [PurchaseInvoiceManagement.tsx:71](./FrontEnd/src/pages/purchase/PurchaseInvoiceManagement.tsx#L71) | Low | “Print” and “Return” buttons have no click handlers. |
| L-03 | Performance | Item report | [item.js:247](./BackEnd/routes/item.js#L247) | Low | Item history query has no pagination/limit. |
| L-04 | Performance | Frontend | [App.tsx:1](./FrontEnd/src/App.tsx#L1) | Low | Eager page imports contribute to a production bundle above Vite's 500 kB warning threshold. |

## Priority actions

1. Add server-side role/permission checks to every financial and inventory mutation route, including cancellation, payment, cheque, return, refund, settlement, stock, and cash-entry operations.
2. Update vulnerable dependencies to patched compatible versions and verify with dependency audits and regression tests.
3. Validate payment/return ownership, amounts, and state transitions; prevent negative stock and concurrent over-reservation.
4. Remove sensitive request-body logging and strengthen password requirements.
5. Fix protected frontend requests that omit bearer tokens and resolve the remaining calculation, reporting, and UI issues.

## Review limitations

This was a source-focused review. No live database, production deployment, concurrency test, or end-to-end browser test was run. TLS termination, security headers, backups, actual CORS behavior, and deployment proxy configuration need operational verification. HR/payroll and a standalone general-ledger module were not found. See the detailed report's “What was not checked / needs checking” section for additional limitations.
