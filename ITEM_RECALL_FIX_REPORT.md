# Item Recall Fix Report

## Root cause

The recall lookup is valid for the verified schema:

```sql
SELECT i.*, b.id AS legacy_brand_id, b.brand_name AS legacy_brand_name
FROM items i
LEFT JOIN brands b ON b.brand_code = i.brand
WHERE i.Product_ID = ?
```

`items.Item_Code` is the primary key, `Product_ID` is the recall key, and the referenced `brands` columns exist. A read-only lookup found `MSP66`.

After finding the item, the route calls `attachOemMappings()`. Its OEM query references `item_oem_parts`; that table is absent in the connected TiDB schema. The direct OEM query returned `ER_NO_SUCH_TABLE` (errno 1146), which explains the hosted generic `Unable to load item.` response when the deployed backend does not handle the missing optional table.

## Fix implemented

`BackEnd/routes/item.js` now handles only a missing `item_oem_parts` table error whose code/errno indicates a missing table and whose message names `item_oem_parts`. In that case, `attachOemMappings()` returns the original item fields with `oemMappings: []`. Other database errors are rethrown and remain HTTP 500. Recall continues to locate items by parameterized `Product_ID` and keeps `Item_Code` as the item key.

The response remains `{ success: true, item: {...} }`; unknown product IDs remain HTTP 404. No schema changes or data writes were made.

## Frontend compatibility

`FrontEnd/src/pages/products/NewItem.tsx` reads `data.item`, uses `Item_Code` and the existing item fields, and safely treats missing/non-array OEM mappings as empty. Sales Invoice item selection uses the item search endpoint and its `Item_Code`, `Product_ID`, description, price and discount fields.

## Files changed in the worktree

- `BackEnd/routes/item.js`
- `FrontEnd/src/pages/products/OpenStock.tsx`
- `FrontEnd/src/pages/sales/SalesInvoice.tsx`
- `FrontEnd/src/pages/sales/SalesOrder.tsx`
- `ITEM_RECALL_FIX_REPORT.md` (this report)

The frontend changes add the existing session bearer header to protected item/customer/stock/order requests. No SQL schema migration was created or run.

## Tests and results

- Read-only TiDB schema check: confirmed `Item_Code` is the `items` primary key, `items.id` is absent, required brand columns exist, and `item_oem_parts` is absent.
- Read-only lookup: `Product_ID = MSP66` found an item with an `Item_Code`.
- Direct OEM query: returned `ER_NO_SUCH_TABLE`/1146 for `item_oem_parts`.
- Local recall route handler for `MSP66`: returned HTTP 200 with the expected product ID, an item code, and `oemMappings: []`.
- Local recall route handler for an unknown product ID: returned HTTP 404.
- `node --check routes/item.js`: passed.
- Frontend production build: passed; Vite reported its existing large-chunk advisory.
- Frontend lint: exited successfully with existing warnings.
- `git diff --check`: passed.

The local item-search route and end-to-end Sales Invoice selection were not completed; the read-only search request stalled during database execution, so those results are not claimed. The hosted Render endpoint was not tested with a live authenticated session; the generic error alone does not reveal the server-side SQL error.

## Remaining issues

- OEM mappings cannot be searched or written until `item_oem_parts` is provisioned. Ordinary item recall works without it.
- The hosted 500 is not confirmed fixed until Render runs the updated backend. The backend change is currently local/uncommitted; Render deployment logs and the authenticated hosted API were not available to verify a live deployment.

## Deployment

1. Review the worktree and ensure no `.env` or other secret files are staged.
2. Commit and push the reviewed backend/frontend changes through the normal repository process (not performed here).
3. In Render, deploy the latest commit for the backend service and wait for the deployment to finish.
4. Redeploy Vercel if it has not already picked up the frontend changes.
5. Test `GET /api/newItem/recall/MSP66` while logged in. Expect HTTP 200 and `oemMappings: []`; test an unknown product ID for HTTP 404.
6. If Render still returns 500, inspect its `Item recall failed` log entry and use the database error code to diagnose the remaining issue. Do not share credentials or session tokens.
