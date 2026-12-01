# Item Save and Search Audit

## 1. Summary

- **Save:** Runtime save/update behavior is **NOT TESTED**. The save endpoint was not called because the audit rules prohibit real writes. Static review shows the core create/update SQL uses the locally verified `items` columns and `Item_Code` identity, but several edge cases are listed below.
- **Search:** The current local route handler returned HTTP 200 for searches by `Item_Code`, `Product_ID`, description, brand, lowercase text, and a no-match term. This tested the checked-out working tree against its configured local database, not the live Render API.
- **Database:** The database connection configured for this workspace reported **MariaDB 10.4.32**, not TiDB. This is not evidence of the database version or schema used by Render. Local `items` has three rows, all with `is_active = 1`; a read-only duplicate scan found no duplicate `Product_ID` groups.
- **Deployment:** The repository is on `master` at `1ae0e80`. The Render/Vercel deployed revisions and environment values were not accessible. Existing local changes are uncommitted; none were committed, pushed, or deployed during this audit.
- **Pre-existing worktree state:** `BackEnd/routes/item.js`, `FrontEnd/src/pages/products/OpenStock.tsx`, `FrontEnd/src/pages/sales/SalesInvoice.tsx`, and `FrontEnd/src/pages/sales/SalesOrder.tsx` were already modified; `ITEM_RECALL_FIX_REPORT.md` was already untracked. This audit added only this report. Nothing was staged, and no `.env` file appeared in status.
- **Safety:** No save/update/delete endpoint was called. Database checks were read-only and used a 10-second client query timeout. No passwords, tokens, connection values, or customer data were recorded.

## 2. Field mapping table

Local schema types below came from `INFORMATION_SCHEMA.COLUMNS`. Application requirements are derived from the form and route validation. “Required” distinguishes create from update where behavior differs.

| Frontend name | Request body property | Backend name / handling | Database column | Database type | Required? | Match or mismatch |
|---|---|---|---|---|---|---|
| `brandCode` / Brand form | `Brand` | Trimmed and uppercased; checked against `brands.brand_code` | `items.brand` | `varchar(20) NOT NULL` | Yes; must identify an existing brand | Match. The route stores the brand code, not `brands.id`. No FK from `items.brand` was found; application validation provides the check. |
| `itemCode` / Item Code | `itemCode` | Trimmed and uppercased; generated when empty on create; required for update | `items.Item_Code` | `varchar(30) NOT NULL`, primary key | Create: generated or supplied. Update: required | Match. This is the item identity used by the save SQL and local item relationships. |
| `productId` / Product ID | `productId` | Trimmed and uppercased; blank defaults to `Item_Code`; max 20 characters | `items.Product_ID` | `varchar(20) NOT NULL` | Database requires it; application supplies `Item_Code` if blank | Length and type match. No unique index or application duplicate check exists, so it is not guaranteed unique. |
| `discription` / Description | `discription` | Accepts `data.discription` or `data.Description`; trims and uppercases | `items.Description` | `varchar(70) NOT NULL` | Yes | Compatible but misspelled request property. The form’s typo and backend alias currently match; changing only one side would break saving. |
| `cost` / Cost | `cost` | Parsed as a non-negative number for users with cost access; otherwise create uses `0`, update preserves stored cost | `items.Cost` | `decimal(12,2) NULL DEFAULT 0.00` | Required by validation when cost access is granted; otherwise server-controlled | Type/range maximum match. Values with more than two fractional digits are not rejected before MySQL stores them in `DECIMAL(12,2)`. |
| `salePrice` / Sale Price | `salePrice` | Parsed as a non-negative number; blank/invalid value rejected | `items.sale_price` | `decimal(12,2) NULL DEFAULT 0.00` | Yes on create and update | Type/range maximum match. Form input lacks an explicit decimal `step`, noted under problems. |
| `discount1` / 1st Discount | `discount1` | Parsed when discount permission is granted; blank becomes `0`; otherwise existing value is retained on update | `items.\`1st_discount\`` | `decimal(12,2) NULL DEFAULT 0.00` | Optional; permission-controlled | Match. |
| `discount2` / 2nd Discount | `discount2` | Same as discount1 | `items.\`2st_discount\`` | `decimal(12,2) NULL DEFAULT 0.00` | Optional; permission-controlled | Match. The database column name is literally `2st_discount`. |
| `discount3` / 3rd Discount | `discount3` | Same as discount1 | `items.\`3st_discount\`` | `decimal(12,2) NULL DEFAULT 0.00` | Optional; permission-controlled | Match. The database column name is literally `3st_discount`. |
| `initialStock` / Initial Stock | `initialStock` | Parsed as non-negative; required for create; ignored on update | `items.stock_quantity` | `decimal(12,2) NULL DEFAULT 0.00` | Create: yes (form defaults to `"0"`). Update: not changed | The item column is compatible, but the same accepted maximum can exceed the narrower `stock_movements` quantity columns (see problems). |
| No form field | No property | Not written by create/update SQL | `items.is_active` | `tinyint(1) NULL DEFAULT 1` | No | Creation receives the DB default `1`; update cannot change status. Search does not filter this field. All three local rows were active. |
| Optional OEM rows | `oemMappings[]` with `brandId`, `brandName`, `partNumber` | Resolves/creates OEM brand, then reads/writes item mapping rows | `item_oem_parts.item_code`, `.brand_id`, `.part_number` | **NOT TESTED:** table absent in checked database | Optional | The local database has no `item_oem_parts` table, so its columns, types, keys, and FK relationships cannot be verified. Ordinary save with no mappings can proceed; non-empty mappings cannot be stored there. |
| No item date field | None | Initial stock movement uses SQL `NOW()` | `items` has no creation/update date column; `stock_movements.movement_date` is `datetime` | See preceding description | No item date input | No item record timestamp is available for comparing when records were saved. |
| Update-mode control | `updateExisting` | Must be literal boolean `true`; selects update rather than create | None | N/A | Set by recall state | Control field only; not stored. |

The form payload and save request are in [`NewItem.tsx`](FrontEnd/src/pages/products/NewItem.tsx#L200). Backend parsing and validation are in [`item.js`](BackEnd/routes/item.js#L360).

## A. Item save trace and behavior

1. **Form and validation:** The form loads brands, generates a preview item code after brand selection, and recalls an existing item by `Product_ID`. It requires a selected brand, a description, and a sale price. Initial stock defaults to zero. Cost and discount inputs are permission-gated in the UI; the backend independently enforces those permissions.
2. **Request:** Submit sends authenticated `POST /api/newItem` with `Brand`, `itemCode`, `productId`, `discription`, `cost`, `salePrice`, `initialStock`, the three discounts, `updateExisting`, and `oemMappings`. The frontend sends values as strings for number inputs.
3. **Route/auth:** [`server.js`](BackEnd/server.js#L47) mounts authentication before API routers and mounts the item router at `/api/newItem` at [line 53](BackEnd/server.js#L53). The save route is `POST /` in [`item.js`](BackEnd/routes/item.js#L360).
4. **Create:** The route validates the brand code, locks the brand row, generates `Item_Code` if absent, defaults blank `Product_ID` to that code, validates the starting quantity, then inserts the item. If initial stock is greater than zero, it inserts an opening movement.
5. **Update:** It locks by `Item_Code`. Existing code without `updateExisting: true` returns 409; update mode for a missing code returns 404. Update changes brand, Product_ID, description, cost, sale price, and discounts. It does not update stock or `is_active`.
6. **Related data/transaction:** The item insert/update and opening stock movement are in a transaction. The route commits on success, attempts rollback on errors/early rejection, and releases the connection in `finally`. `stock_movements.item_code` has a local FK to `items.Item_Code`. `sales_invoice_items.item_code` also references `items.Item_Code`. `stock_reservations.item_code` has no local FK to `items`; its FKs point to sales-order rows.
7. **OEM behavior:** When an OEM list is supplied, each mapping is validated. A new OEM brand can be inserted into `brands` inside the transaction. With the OEM table missing, empty mappings are tolerated; a non-empty mapping write fails and the transaction is rolled back with HTTP 503. The audit did not execute this write path.
8. **SQL safety:** User values in item, brand, and stock SQL are parameterized. The generated list of OEM placeholders is based on item codes read from the database. No save endpoint was called.

### Create/update edge cases checked statically

- **Whitespace and case:** Brand, item code, Product_ID, description, and OEM part number are trimmed and uppercased before storage; internal spaces are retained. The local collation is case-insensitive.
- **Empty values:** Empty Item_Code triggers generation only for create; update requires Item_Code. Empty Product_ID becomes Item_Code. Empty brand/description/sale price is rejected. Empty initial stock is rejected on create, while the form initializes it to zero. Cost and discounts are permission-controlled; blank editable discounts become zero.
- **Numbers:** The shared parser accepts finite non-negative values up to `9999999999.99`. Database decimal columns store two fractional digits, but the route does not reject values with greater precision. The opening-stock movement columns are narrower than `items.stock_quantity`.
- **Dates:** There are no item date inputs or item timestamp columns. Opening-stock movement dates are generated by SQL `NOW()`.
- **Duplicates:** Duplicate Item_Code is checked and the primary key enforces it. Product_ID is neither checked by the route nor unique in the local schema. The current local read-only duplicate scan found none.
- **Generated code:** The generator checks that the numeric serial is a safe integer, but does not check the final generated string against the 30-character Item_Code limit. A sufficiently long brand code and serial could exceed the column length; this was not reproduced against data.
- **Brand status:** The form’s `/api/brands` list includes all brand rows, and item save checks brand_code existence but not `brands.status`. Inactive brands are therefore selectable and accepted. If inactive brands should be disallowed, enforce the rule in the form and save transaction.

## B. Item search trace

1. **Input/API:** Sales Invoice, Sales Order, New Item, Open Stock, Item Inquiry, Product Search, Purchase Invoice, and Purchase Invoice Return all call `/api/newItem/search`. Most send `q`; Product Search sends optional `description`, `itemCode`, `productId`, `partNumber`, and `brandId`. These callers expect `data.items` and the inspected consumers guard it with `Array.isArray`.
2. **Authentication/route order:** The global auth middleware is mounted before `/api/newItem`. The search route is registered at [`item.js`](BackEnd/routes/item.js#L121), before the later report/recall routes; no earlier catch-all route shadows it. Current frontend search calls include `authHeaders()`.
3. **Search SQL:** The route searches `items.Item_Code`, `Product_ID`, `Description`, `brand`, and `brands.brand_name`; optional OEM matching uses `item_oem_parts`. It joins `brands` by `brands.brand_code = items.brand`, and calculates reserved/draft quantities from `stock_reservations`, `sales_invoice_items`, and `sales_invoices`.
4. **Filtering/order/limits:** `q` becomes a parameterized `%term%` pattern. Description, code, Product_ID, part number, and brand filters are optional. The current working tree adds `LIMIT 50` and a 10-second mysql2 query inactivity timeout for search and OEM retrieval. Values remain parameterized.
5. **Response/rendering:** Success returns `{ success: true, items: [...] }`; search errors return HTTP 500 and `{ success: false, items: [], message: "Unable to search items." }`. Sales Invoice maps the array and renders each result by `Item_Code`; its empty-result path renders “No items found.”
6. **Collation/indexes:** Local item and brand character columns use `utf8mb4_general_ci`, so the tested lowercase Product_ID matched. `items` has only the primary index on `Item_Code`; `Product_ID`, `Description`, and `brand` have no indexes. The `%term%` patterns are not normally served by a B-tree index. Local table size is only three rows; production scale was not checked.
7. **Status:** Search does not filter by `is_active`. The current local rows are all active, so no inactive-row behavior was observable.

### Pages using the item-search route

- [`NewItem.tsx`](FrontEnd/src/pages/products/NewItem.tsx#L135)
- [`ItemInquiry.tsx`](FrontEnd/src/pages/products/ItemInquiry.tsx#L46)
- [`SearchProduct.tsx`](FrontEnd/src/pages/products/SearchProduct.tsx#L93)
- [`OpenStock.tsx`](FrontEnd/src/pages/products/OpenStock.tsx#L26)
- [`PurchaseInvoice.tsx`](FrontEnd/src/pages/purchase/PurchaseInvoice.tsx#L56)
- [`PurchaseInvoiceReturn.tsx`](FrontEnd/src/pages/purchase/PurchaseInvoiceReturn.tsx#L73)
- [`SalesInvoice.tsx`](FrontEnd/src/pages/sales/SalesInvoice.tsx#L175)
- [`SalesOrder.tsx`](FrontEnd/src/pages/sales/SalesOrder.tsx#L82)

## 3. Problems: severity | file:line | evidence | proposed fix

| Severity | File:line | Evidence | Proposed fix |
|---|---|---|---|
| Medium | [`item.js`](BackEnd/routes/item.js#L443) | Duplicate handling checks `Item_Code`, but the local `items` indexes show only the `Item_Code` primary key. `Product_ID` has no unique index and the save route does not query for an existing Product_ID. A read-only local scan found zero current duplicate groups, but future duplicate Product_IDs are possible and recall by Product_ID can then be ambiguous. | Confirm that Product_ID must be unique. If confirmed, validate duplicates in the save transaction and add an approved unique index only after checking existing production data. No schema change was made. |
| Medium | [`NewItem.tsx`](FrontEnd/src/pages/products/NewItem.tsx#L425) | Cost, sale price, and discounts use `type="number"` without `step`; the browser default step is 1, while their database columns are `DECIMAL(12,2)`. Fractional prices/discounts may fail native form validation. Initial stock explicitly uses `step="any"`. | Set price/discount input steps to `0.01` (or `any` with equivalent server-side validation). |
| Medium | [`item.js`](BackEnd/routes/item.js#L456) | `parseNonNegativeNumber` allows up to `9999999999.99` for initial stock. `items.stock_quantity` is `DECIMAL(12,2)`, but the opening-movement columns `stock_movements.quantity_change` and `quantity_after` are `DECIMAL(10,2)` (maximum 99,999,999.99). A larger positive opening quantity can fail the movement insert and roll back item creation. | Validate initial stock against the narrower related-column maximum, or align schemas in a separately approved migration. No such input was submitted. |
| Low | [`item.js`](BackEnd/routes/item.js#L29) | Generated Item_Code strings are not length-checked after the serial is appended. A 20-character brand code plus a sufficiently long serial can exceed `items.Item_Code VARCHAR(30)`. | Validate the generated result length before insert and return a clear validation response. |
| Medium | [`item.js`](BackEnd/routes/item.js#L492) | Local `item_oem_parts` is absent. Empty mapping lists are tolerated, but non-empty mapping writes require that table and return 503/rollback when it is missing. OEM table structure and live presence are unverified. | Provision/verify the OEM table through an approved schema process, or keep OEM entry unavailable until it exists. No migration or write was performed. |
| Low | [`NewItem.tsx`](FrontEnd/src/pages/products/NewItem.tsx#L218), [`item.js`](BackEnd/routes/item.js#L366) | The frontend calls the property `discription`; the backend supports that typo plus `Description`. It currently works but is an easy contract to break. | Normalize the request contract to `description` in a separately reviewed compatibility change. |
| Low | [`item.js`](BackEnd/routes/item.js#L137) | Search selects no `is_active` value and has no active-status predicate. The column defaults to active and all three local rows are active, but inactive items would not be excluded by this SQL. | Confirm expected behavior; if only active items should be searchable, add an explicit predicate and include the status field where the UI needs it. |
| Low | [`item.js`](BackEnd/routes/item.js#L422), [`brand.js`](BackEnd/routes/brand.js#L34) | The brand list returns active and inactive rows; item save validates only that a brand_code exists. Inactive brands are selectable and accepted. | Confirm whether inactive brands may be assigned; if not, filter the list and validate `status = 'active'` in the save transaction. |
| Low | [`item.js`](BackEnd/routes/item.js#L533) | Save failure logging records only `err.code` (and rollback logging only its code), while the client receives a generic message. This limits diagnosis of future save failures. | Log safe server-side error details such as code, SQL message, and stack while keeping the API response generic. No actual save error was induced. |
| Medium (adjacent route) | [`item.js`](BackEnd/routes/item.js#L294) | A `GET /api/newItem/create-table` handler executes `CREATE TABLE IF NOT EXISTS customers`; it is not part of save/search and was not called. Global authentication applies, but this route does not show an administrator check. | Remove/disable the legacy DDL route or restrict it to an explicit administrator-only maintenance operation. No schema-changing request was made. |

## 4. Test results: test | status code | result count | time

All search tests invoked the local Express route handler with a mock authenticated user. They are **not** network HTTP requests and do not test Render.

| Test | Status code | Result count | Time |
|---|---:|---:|---:|
| Search by existing Item_Code | 200 | 1 | 109 ms |
| Search by Product_ID `MSP66` | 200 | 1 | 108 ms |
| Search by description substring | 200 | 2 | 109 ms |
| Search by the description filter parameter | 200 | 2 | 96 ms |
| Search by the item’s brand (value not included in report) | 200 | 3 | 10 ms |
| Lowercase Product_ID `msp66` | 200 | 1 | 68 ms |
| Non-matching term | 200 | 0 | 73 ms |

Additional read-only database findings:

- `SELECT VERSION()` returned MariaDB 10.4.32.
- `items` row count: 3; active: 3; inactive: 0; null status: 0.
- Duplicate Product_ID group count: 0.
- `SHOW INDEX FROM items`: only `PRIMARY(Item_Code)`.
- Local `item_oem_parts` table is absent.
- Local FKs include `sales_invoice_items.item_code -> items.Item_Code` and `stock_movements.item_code -> items.Item_Code`; no item FK was found for `stock_reservations.item_code`.
- The local schema table list contains no item audit/history table; `items` has no creation timestamp.

## 5. Exact error messages

These are source-defined messages, not errors observed during save tests:

- Search route failure response: `Unable to search items.`
- Frontend search fallback: `Item search failed.`
- Save route generic failure response: `Unable to save item.`
- Duplicate Item_Code response: `This item code already exists. Recall the item before updating it.`
- Duplicate-key response: `The item code, product ID, or OEM part number is already in use.` This message overstates Product_ID enforcement because the checked local schema does not uniquely constrain Product_ID.
- Missing OEM mapping write response: `OEM mappings are unavailable because the OEM mapping table is not configured.`

The earlier live-site 500 and generic search message were user-reported. No current live response body or database error code was independently captured. No save error message was produced because save/update endpoints were not called.

## 6. Root cause of the search failure (proven or only suspected)

**Live root cause: only suspected, not proven.** The current local route handler passed the requested search cases against the locally configured MariaDB database. The live Render database and deployed commit were not checked.

The leading hypothesis is the OEM-table deployment mismatch: the current checked-out commit is `1ae0e80`, while the working-tree changes in `BackEnd/routes/item.js` add the missing-table-only OEM fallback. The committed version therefore may still query `item_oem_parts` unconditionally. If Render is running that committed version against a database without the table, search can return the generic 500. The local database also lacks `item_oem_parts`, but its working-tree route handles that case and returns results. This does not prove which revision or schema is live.

Search SQL and related columns matched the local schema, including the `Item_Code` primary key. No other local SQL mismatch was established. The local production-sized data volume, TiDB behavior, and server-side Render error were not available to rule out other causes.

## 7. Not tested and why

- **Any item create/update/save, item-code endpoint, OEM write, stock movement write, or delete:** not tested; the audit rules prohibit write endpoints and the transaction writes data.
- **Comparing records saved before vs. after recent changes:** not possible from the checked schema. `items` has no created/updated timestamp, the schema has no item audit/history table, and current rows cannot be attributed to a source-code revision.
- **Render/Vercel deployed commit, live environment values, live API URL value, and live schema/version:** not checked; no deployment dashboard access was available. Only variable names were inspected (`VITE_API_URL`; `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT`, `DB_SSL_CA`). Values were not read or recorded.
- **TiDB-specific schema and OEM mapping table structure:** not checked against the live database. The connection available to this workspace reported MariaDB 10.4.32 and had no `item_oem_parts` table.
- **Authenticated HTTP/browser rendering:** not tested; route-handler tests bypassed the auth middleware with a test user. No browser page was shared.
- **OEM mappings when the table exists:** not tested; the checked database lacks the table.
- **Full-query production query plan/performance:** not tested; the local database contains only three item rows, and its indexed columns do not represent production scale.

