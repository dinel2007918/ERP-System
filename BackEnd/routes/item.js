import express from "express";
import db from "../dataBase.js";
import util from "util";
import crypto from "crypto";
import { hasUserAccess } from "../authMiddleware.js";
const router = express.Router();
const queryAsync = util.promisify(db.query).bind(db);
const SEARCH_QUERY_TIMEOUT_MS = 10000;

function querySearchAsync(sql, params) {
    return queryAsync({ sql, timeout: SEARCH_QUERY_TIMEOUT_MS }, params);
}

function parseNonNegativeNumber(value, maxValue = 9999999999.99) {
    const number = typeof value === "number"
        ? value
        : typeof value === "string" && value.trim() !== ""
            ? Number(value)
            : Number.NaN;
    return Number.isFinite(number) && number >= 0 && number <= maxValue
        ? number
        : null;
}

function logItemError(context, error) {
    console.error(`${context}:`, {
        code: error?.code || "UNKNOWN",
        sqlMessage: error?.sqlMessage || null,
        stack: error?.stack || null
    });
}

async function generateNextItemCode(queryable, brandCode) {
    const serialStart = brandCode.length + 1;
    const [results] = await queryable.query(`
        SELECT MAX(CAST(SUBSTRING(Item_Code, ?) AS UNSIGNED)) AS maxSerial
        FROM items
        WHERE LEFT(Item_Code, ?) = ?
          AND SUBSTRING(Item_Code, ?) REGEXP '^[0-9]+$'
    `, [serialStart, brandCode.length, brandCode, serialStart]);
    const nextSerial = Number(results[0].maxSerial || 0) + 1;
    if (!Number.isSafeInteger(nextSerial)) {
        throw new Error("The generated item serial exceeds the supported range.");
    }
    return `${brandCode}${String(nextSerial).padStart(3, "0")}`;
}

async function attachOemMappings(items) {
    if (items.length === 0) return items;
    const itemCodes = items.map(item => item.Item_Code);
    const placeholders = itemCodes.map(() => "?").join(", ");
    let mappings;
    try {
        mappings = await querySearchAsync(`
            SELECT op.item_code, b.id AS brand_id, b.brand_code, b.brand_name, op.part_number
            FROM item_oem_parts op
            JOIN brands b ON b.id = op.brand_id
            WHERE op.item_code IN (${placeholders})
            ORDER BY b.brand_name, op.part_number
        `, itemCodes);
    } catch (error) {
        if (!isMissingOemTable(error)) throw error;
        return items.map(item => ({ ...item, oemMappings: [] }));
    }

    const byItemCode = new Map();
    for (const mapping of mappings) {
        const group = byItemCode.get(mapping.item_code) || [];
        group.push({
            brandId: mapping.brand_id,
            brandCode: mapping.brand_code,
            brandName: mapping.brand_name,
            partNumber: mapping.part_number
        });
        byItemCode.set(mapping.item_code, group);
    }
    return items.map(item => ({ ...item, oemMappings: byItemCode.get(item.Item_Code) || [] }));
}

async function resolveBrand(connection, mapping) {
    if (mapping.brandId) {
        const [brands] = await connection.query(
            "SELECT id, brand_code, brand_name FROM brands WHERE id = ?",
            [mapping.brandId]
        );
        if (brands.length === 0) throw new Error(`Selected brand ${mapping.brandId} was not found.`);
        return brands[0];
    }

    const brandName = mapping.brandName.trim().toUpperCase();
    const [matches] = await connection.query(
        "SELECT id, brand_code, brand_name FROM brands WHERE UPPER(brand_name) = ? LIMIT 1",
        [brandName]
    );
    if (matches.length > 0) return matches[0];

    const brandCode = `AUTO${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    try {
        const [result] = await connection.query(
            "INSERT INTO brands (brand_code, brand_name, status) VALUES (?, ?, 'active')",
            [brandCode, brandName]
        );
        return { id: result.insertId, brand_code: brandCode, brand_name: brandName };
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            const [existing] = await connection.query(
                "SELECT id, brand_code, brand_name FROM brands WHERE UPPER(brand_name) = ? LIMIT 1",
                [brandName]
            );
            if (existing.length > 0) return existing[0];
        }
        throw error;
    }
}

function withoutCost(item) {
    const itemWithoutCost = { ...item };
    delete itemWithoutCost.Cost;
    return itemWithoutCost;
}

function isMissingOemTable(error) {
    const isMissingTableError = error?.code === "ER_NO_SUCH_TABLE" || error?.errno === 1146;
    const message = `${error?.sqlMessage || ""} ${error?.message || ""}`.toLowerCase();
    return isMissingTableError && message.includes("item_oem_parts");
}

// Search items (for autocomplete in Item Inquiry)
router.get("/search", async (req, res) => {
    try {
        const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
        const description = typeof req.query.description === "string" ? req.query.description.trim() : "";
        const itemCode = typeof req.query.itemCode === "string" ? req.query.itemCode.trim() : "";
        const productId = typeof req.query.productId === "string" ? req.query.productId.trim() : "";
        const partNumber = typeof req.query.partNumber === "string" ? req.query.partNumber.trim() : "";
        const searchParam = `%${q}%`;
        // Match description terms only at word boundaries, then rank by the first match position.
        const descriptionRegex = `(^|[^[:alnum:]])${description.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").toUpperCase()}`;
        const rawBrandId = typeof req.query.brandId === "string" ? req.query.brandId : "";
        const brandId = rawBrandId ? Number(rawBrandId) : null;
        if (rawBrandId && (!Number.isSafeInteger(brandId) || brandId <= 0)) {
            return res.status(400).json({ success: false, items: [], message: "Invalid brand filter." });
        }

        const buildSearchQuery = includeOem => `
            SELECT DISTINCT i.Item_Code, i.Product_ID, i.Description, i.Cost, i.sale_price,
                   i.\`1st_discount\`, i.\`2st_discount\`, i.\`3st_discount\`,
                   i.stock_quantity, 'Main Warehouse' AS warehouse_name, legacy_brand.brand_name AS legacy_brand_name,
                   (SELECT COALESCE(SUM(reserved_quantity - COALESCE(released_quantity, 0)), 0)
                    FROM stock_reservations
                    WHERE item_code = i.Item_Code AND status IN ('RESERVED', 'PARTIALLY_RELEASED')) AS reserved_stock,
                   (SELECT COALESCE(SUM(sii.quantity), 0)
                    FROM sales_invoice_items sii
                    JOIN sales_invoices si ON sii.invoice_id = si.id
                    WHERE sii.item_code = i.Item_Code AND si.status = 'DRAFT') AS draft_stock
            FROM items i
            LEFT JOIN brands legacy_brand ON legacy_brand.brand_code = i.brand
            WHERE (
                ? = ''
                OR LOWER(i.Item_Code) LIKE LOWER(?)
                OR LOWER(i.Product_ID) LIKE LOWER(?)
                OR LOWER(i.Description) LIKE LOWER(?)
                OR LOWER(i.brand) LIKE LOWER(?)
                OR LOWER(legacy_brand.brand_name) LIKE LOWER(?)
                ${includeOem ? `OR EXISTS (
                    SELECT 1 FROM item_oem_parts search_oem
                    WHERE search_oem.item_code = i.Item_Code AND LOWER(search_oem.part_number) LIKE LOWER(?)
                )` : ""}
            )
            AND (? = '' OR UPPER(i.Description) REGEXP ?)
            AND (? = '' OR LOWER(i.Item_Code) LIKE LOWER(?))
            AND (? = '' OR LOWER(i.Product_ID) LIKE LOWER(?))
            AND ${includeOem ? `(
                ? = ''
                OR EXISTS (
                    SELECT 1 FROM item_oem_parts part_oem
                    WHERE part_oem.item_code = i.Item_Code AND LOWER(part_oem.part_number) LIKE LOWER(?)
                )
            )` : `? = ''`}
            AND ${includeOem ? `(
                ? IS NULL
                OR legacy_brand.id = ?
                OR EXISTS (
                    SELECT 1 FROM item_oem_parts filter_oem
                    WHERE filter_oem.item_code = i.Item_Code AND filter_oem.brand_id = ?
                )
            )` : `(? IS NULL OR legacy_brand.id = ?)`}
            ORDER BY
                CASE WHEN ? = '' THEN 0 ELSE REGEXP_INSTR(UPPER(i.Description), ?) END,
                i.Description, i.Item_Code
            LIMIT 50
        `;
        const buildSearchParams = includeOem => [
            q, searchParam, searchParam, searchParam, searchParam, searchParam,
            ...(includeOem ? [searchParam] : []),
            description, descriptionRegex,
            itemCode, `%${itemCode}%`,
            productId, `%${productId}%`,
            partNumber,
            ...(includeOem ? [`%${partNumber}%`] : []),
            brandId, brandId,
            ...(includeOem ? [brandId] : []),
            description, descriptionRegex
        ];
        let results;
        try {
            results = await querySearchAsync(buildSearchQuery(true), buildSearchParams(true));
        } catch (error) {
            if (!isMissingOemTable(error)) throw error;
            results = await querySearchAsync(buildSearchQuery(false), buildSearchParams(false));
        }
        const products = await attachOemMappings(results);
        const items = hasUserAccess(req.user, 'cost_price_access')
            ? products
            : products.map(withoutCost);
        res.json({ success: true, items });
    } catch (err) {
        logItemError("Item search failed", err);
        res.status(500).json({ success: false, items: [], message: "Unable to search items." });
    }
});

// Get comprehensive item report
router.get("/report/:itemCode", async (req, res) => {
    try {
        const itemCode = req.params.itemCode;
        const canAccessCosts = hasUserAccess(req.user, 'cost_price_access');

        // 1. Fetch item details
        const items = await queryAsync("SELECT * FROM items WHERE Item_Code = ?", [itemCode]);
        if (items.length === 0) return res.status(404).json({ error: "Item not found" });
        const item = items[0];

        // 2. Fetch Aggregations (Sales, Purchases, Returns)
        const [salesAgg] = await queryAsync("SELECT SUM(quantity) as total_qty, SUM(line_total) as total_val FROM sales_invoice_items WHERE item_code = ?", [itemCode]);
        const [purchAgg] = await queryAsync("SELECT SUM(quantity) as total_qty, SUM(line_total) as total_val FROM purchase_invoice_items WHERE item_code = ?", [itemCode]);
        const [sRetAgg] = await queryAsync("SELECT SUM(quantity) as total_qty, SUM(line_total) as total_val FROM sales_return_items WHERE item_code = ?", [itemCode]);
        // Note: purchase_returns not implemented in Phase 1 schema based on my script, we'll return 0 for now.

        // 3. Last stock update
        const lastStock = await queryAsync("SELECT movement_date FROM stock_movements WHERE item_code = ? ORDER BY movement_date DESC LIMIT 1", [itemCode]);
        const last_update = lastStock.length > 0 ? lastStock[0].movement_date : null;

        // Virtual Draft and Reserved
        const draftAgg = await queryAsync("SELECT COALESCE(SUM(sii.quantity), 0) as draft_qty FROM sales_invoice_items sii JOIN sales_invoices si ON sii.invoice_id = si.id WHERE sii.item_code = ? AND si.status = 'DRAFT'", [itemCode]);
        const resAgg = await queryAsync("SELECT COALESCE(SUM(reserved_quantity - COALESCE(released_quantity, 0)), 0) as res_qty FROM stock_reservations WHERE item_code = ? AND status IN ('RESERVED', 'PARTIALLY_RELEASED')", [itemCode]);

        // 4. Detailed History (Invoices only as requested: Purchases on top, then Sales, sorted by date)
        const history = await queryAsync(`
            SELECT 'purchase' as movement_type, pii.quantity as quantity_change, pi.invoice_number as reference_id, s.supplier_name as entity_name, pii.unit_cost as price, pi.invoice_date as movement_date 
            FROM purchase_invoice_items pii
            JOIN purchase_invoices pi ON pii.invoice_id = pi.id
            LEFT JOIN suppliers s ON pi.supplier_id = s.id
            WHERE pii.item_code = ?
            UNION ALL
            SELECT 'sales' as movement_type, sii.quantity as quantity_change, si.invoice_number as reference_id, c.customer_name as entity_name, sii.unit_price as price, si.invoice_date as movement_date 
            FROM sales_invoice_items sii
            JOIN sales_invoices si ON sii.invoice_id = si.id
            LEFT JOIN customers c ON si.customer_id = c.id
            WHERE sii.item_code = ?
            ORDER BY movement_type ASC, movement_date DESC
        `, [itemCode, itemCode]);

        const summary = {
            total_sold_qty: salesAgg.total_qty || 0,
            total_sold_val: salesAgg.total_val || 0,
            total_purchased_qty: purchAgg.total_qty || 0,
            total_sales_return_qty: sRetAgg.total_qty || 0,
            total_sales_return_val: sRetAgg.total_val || 0,
            total_purchase_return_qty: 0,
            total_purchase_return_val: 0,
            total_draft_qty: draftAgg[0].draft_qty || 0,
            total_reserved_qty: resAgg[0].res_qty || 0,
            last_stock_update: last_update
        };
        if (canAccessCosts) {
            summary.total_purchased_val = purchAgg.total_val || 0;
        }

        res.json({
            success: true,
            item: canAccessCosts ? item : withoutCost(item),
            summary,
            history: canAccessCosts
                ? history
                : history.map(movement => movement.movement_type === 'purchase'
                    ? (({ price, ...movementWithoutCost }) => movementWithoutCost)(movement)
                    : movement)
        });
    } catch (err) {
        console.error("Item report failed:", err.code || "UNKNOWN");
        res.status(500).json({ success: false, message: "Unable to load item report." });
    }
});

// Recall item by Product ID
router.get("/recall/:productId", async (req, res) => {
    const product_id = req.params.productId;
    try {
        const results = await queryAsync(`
            SELECT i.*, b.id AS legacy_brand_id, b.brand_name AS legacy_brand_name
            FROM items i
            LEFT JOIN brands b ON b.brand_code = i.brand
            WHERE i.Product_ID = ?
        `, [product_id]);
        if (results.length === 0) return res.status(404).json({ success: false, message: "Item not found" });

        const [item] = await attachOemMappings([results[0]]);
        const responseItem = hasUserAccess(req.user, 'cost_price_access') ? item : withoutCost(item);
        res.json({ success: true, item: responseItem });
    } catch (err) {
        logItemError("Item recall failed", err);
        res.status(500).json({ success: false, message: "Unable to load item." });
    }
});

// Generate the next sequential item code from the selected brand code.
router.post("/next-item-code", async (req, res) => {
    const brandCode = typeof req.body?.brandCode === "string"
        ? req.body.brandCode.trim().toUpperCase()
        : "";

    if (!brandCode || brandCode.length > 20) {
        return res.status(400).json({ success: false, message: "A valid brand code is required." });
    }

    try {
        const [brands] = await db.promise().query(
            "SELECT brand_code FROM brands WHERE brand_code = ?",
            [brandCode]
        );
        if (brands.length === 0) {
            return res.status(404).json({ success: false, message: "Brand not found." });
        }
        const itemCode = await generateNextItemCode(db.promise(), brandCode);
        if (itemCode.length > 30) {
            return res.status(400).json({ success: false, message: "Generated item code exceeds the 30-character limit." });
        }
        return res.json({ success: true, itemCode });
    } catch (err) {
        console.error("Item code generation failed:", err.code || "UNKNOWN");
        return res.status(500).json({ success: false, message: "Unable to generate item code." });
    }
});

// Save a new item
router.post("/", async (req, res) => {
    const data = req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    const Brand = typeof data.Brand === "string" ? data.Brand.trim().toUpperCase() : "";
    let Item_Code = typeof data.itemCode === "string" ? data.itemCode.trim().toUpperCase() : "";
    const Description = typeof (data.discription ?? data.Description) === "string"
        ? (data.discription ?? data.Description).trim().toUpperCase()
        : "";
    let Product_ID = typeof data.productId === "string" && data.productId.trim()
        ? data.productId.trim().toUpperCase()
        : "";
    const sale_price = parseNonNegativeNumber(data.salePrice);
    const updateExisting = data.updateExisting === true;
    const canAccessCosts = hasUserAccess(req.user, 'cost_price_access');
    const canModifyDiscounts = hasUserAccess(req.user, 'max_disc_modify');
    const mappingsProvided = Array.isArray(data.oemMappings);
    const mappings = mappingsProvided ? data.oemMappings : [];

    if (data.oemMappings !== undefined && !mappingsProvided) {
        return res.status(400).json({ success: false, message: "OEM mappings must be provided as a list." });
    }
    if (!Brand || Brand.length > 20 || !Description || Description.length > 70
        || (data.productId !== undefined && typeof data.productId !== "string")
        || Product_ID.length > 20 || sale_price === null) {
        return res.status(400).json({ success: false, message: "Product name, brand, and a valid selling price are required." });
    }
    if (Item_Code.length > 30 || (updateExisting && !Item_Code)) {
        return res.status(400).json({ success: false, message: "A valid item code is required." });
    }

    const mappingIsInvalid = mappings.some(mapping => {
        if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) return true;
        const hasBrandId = mapping.brandId !== null && mapping.brandId !== undefined && mapping.brandId !== "";
        const hasBrandName = typeof mapping.brandName === "string" && mapping.brandName.trim().length > 0;
        const validBrandId = Number.isSafeInteger(Number(mapping.brandId)) && Number(mapping.brandId) > 0;
        return (hasBrandId ? !validBrandId : !hasBrandName)
            || (hasBrandName && mapping.brandName.trim().length > 100)
            || typeof mapping.partNumber !== "string"
            || !mapping.partNumber.trim()
            || mapping.partNumber.trim().length > 120;
    });
    if (mappingIsInvalid) {
        return res.status(400).json({ success: false, message: "Each optional OEM mapping must include a brand and part number." });
    }

    const submittedCost = canAccessCosts ? parseNonNegativeNumber(data.cost) : 0;
    const submittedDiscounts = canModifyDiscounts
        ? [data.discount1, data.discount2, data.discount3].map(value =>
            value === undefined || value === null || value === "" ? 0 : parseNonNegativeNumber(value)
        )
        : null;
    if (submittedCost === null || (submittedDiscounts && submittedDiscounts.includes(null))) {
        return res.status(400).json({ success: false, message: "Cost and discounts must be valid non-negative amounts." });
    }

    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();

        const [brandRows] = await connection.query(
            "SELECT id FROM brands WHERE brand_code = ? FOR UPDATE",
            [Brand]
        );
        if (brandRows.length === 0) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "Select a valid brand before saving the item." });
        }
        if (!Item_Code) {
            Item_Code = await generateNextItemCode(connection, Brand);
            if (Item_Code.length > 30) {
                await connection.rollback();
                return res.status(400).json({ success: false, message: "Generated item code exceeds the 30-character limit." });
            }
        }
        if (!Product_ID) Product_ID = Item_Code;
        if (!Product_ID || Product_ID.length > 20) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "A valid product ID of at most 20 characters is required." });
        }

        const [existingItems] = await connection.query(
            "SELECT Cost, stock_quantity, `1st_discount`, `2st_discount`, `3st_discount` FROM items WHERE Item_Code = ? FOR UPDATE",
            [Item_Code]
        );
        const existing = existingItems[0];
        if (existing && !updateExisting) {
            await connection.rollback();
            return res.status(409).json({ success: false, message: "This item code already exists. Recall the item before updating it." });
        }
        if (!existing && updateExisting) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: "The recalled item no longer exists. Search and recall it again." });
        }

        const Cost = canAccessCosts ? submittedCost : (existing?.Cost ?? 0);
        const first_discount = canModifyDiscounts ? submittedDiscounts[0] : (existing?.["1st_discount"] ?? 0);
        const second_discount = canModifyDiscounts ? submittedDiscounts[1] : (existing?.["2st_discount"] ?? 0);
        const third_discount = canModifyDiscounts ? submittedDiscounts[2] : (existing?.["3st_discount"] ?? 0);
        const initialStock = parseNonNegativeNumber(data.initialStock, 99999999.99);
        if (!existing && initialStock === null) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "Initial stock must be a valid quantity up to 99999999.99." });
        }

        const resolvedBrands = [];
        for (const mapping of mappings) {
            resolvedBrands.push(await resolveBrand(connection, mapping));
        }

        if (existing) {
            await connection.query(`
                UPDATE items
                SET brand = ?, Product_ID = ?, Description = ?, Cost = ?, sale_price = ?,
                    \`1st_discount\` = ?, \`2st_discount\` = ?, \`3st_discount\` = ?
                WHERE Item_Code = ?
            `, [Brand, Product_ID, Description, Cost, sale_price, first_discount, second_discount, third_discount, Item_Code]);
        } else {
            await connection.query(`
                INSERT INTO items
                    (brand, Item_Code, Product_ID, Description, Cost, sale_price, stock_quantity,
                     \`1st_discount\`, \`2st_discount\`, \`3st_discount\`)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                Brand, Item_Code, Product_ID, Description, Cost, sale_price, initialStock,
                first_discount, second_discount, third_discount
            ]);
        }

        if (!existing && initialStock > 0) {
            await connection.query(`
                INSERT INTO stock_movements
                    (item_code, movement_type, quantity_change, quantity_after, reason, reference_id, movement_date)
                VALUES (?, 'opening_stock', ?, ?, 'INITIAL_STOCK', ?, NOW())
            `, [Item_Code, initialStock, initialStock, Item_Code]);
        }
        if (mappingsProvided) {
            if (existing) {
                try {
                    await connection.query("DELETE FROM item_oem_parts WHERE item_code = ?", [Item_Code]);
                } catch (error) {
                    if (!(mappings.length === 0 && isMissingOemTable(error))) throw error;
                }
            }
            for (let index = 0; index < mappings.length; index += 1) {
                const partNumber = mappings[index].partNumber.trim().toUpperCase();
                await connection.query(
                    "INSERT INTO item_oem_parts (item_code, brand_id, part_number) VALUES (?, ?, ?)",
                    [Item_Code, resolvedBrands[index].id, partNumber]
                );
            }
        }
        await connection.commit();
        res.json({
            success: true,
            message: existing ? "Item updated successfully." : "Item created successfully.",
            itemCode: Item_Code,
            productId: Product_ID
        });
    } catch (err) {
        logItemError("Item save failed", err);
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                logItemError("Item transaction rollback failed", rollbackError);
            }
        }
        if (isMissingOemTable(err)) {
            return res.status(503).json({
                success: false,
                message: "OEM mappings are unavailable because the OEM mapping table is not configured."
            });
        }
        if (err.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ success: false, message: "The item code, product ID, or OEM part number is already in use." });
        }
        res.status(500).json({ success: false, message: "Unable to save item." });
    } finally {
        if (connection) connection.release();
    }
});

export default router;