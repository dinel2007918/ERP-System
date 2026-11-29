import express from "express";
import db from "../dataBase.js";
import util from "util";
import crypto from "crypto";
import { hasUserAccess } from "../authMiddleware.js";
const router = express.Router();
const queryAsync = util.promisify(db.query).bind(db);

async function generateNextItemCode(queryable, brandCode) {
    const serialStart = brandCode.length + 1;
    const [results] = await queryable.query(`
        SELECT MAX(CAST(SUBSTRING(Item_Code, ?) AS UNSIGNED)) AS maxSerial
        FROM items
        WHERE LEFT(Item_Code, ?) = ?
          AND SUBSTRING(Item_Code, ?) REGEXP '^[0-9]+$'
    `, [serialStart, brandCode.length, brandCode, serialStart]);
    const nextSerial = results[0].maxSerial ? results[0].maxSerial + 1 : 1;
    return `${brandCode}${String(nextSerial).padStart(3, "0")}`;
}

async function attachOemMappings(items) {
    if (items.length === 0) return items;
    const ids = items.map(item => item.id);
    const placeholders = ids.map(() => "?").join(", ");
    const [mappings] = await queryAsync(`
        SELECT op.item_id, b.id AS brand_id, b.brand_code, b.brand_name, op.part_number
        FROM item_oem_parts op
        JOIN brands b ON b.id = op.brand_id
        WHERE op.item_id IN (${placeholders})
        ORDER BY b.brand_name, op.part_number
    `, ids);
    const byItemId = new Map();
    for (const mapping of mappings) {
        const group = byItemId.get(mapping.item_id) || [];
        group.push({
            brandId: mapping.brand_id,
            brandCode: mapping.brand_code,
            brandName: mapping.brand_name,
            partNumber: mapping.part_number
        });
        byItemId.set(mapping.item_id, group);
    }
    return items.map(item => ({ ...item, oemMappings: byItemId.get(item.id) || [] }));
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
        const brandId = rawBrandId ? Number.parseInt(rawBrandId, 10) : null;
        if (rawBrandId && (!Number.isInteger(brandId) || brandId <= 0)) {
            return res.status(400).json({ success: false, message: "Invalid brand filter." });
        }

        const query = `
            SELECT DISTINCT i.id, i.Item_Code, i.Product_ID, i.Description, i.Cost, i.sale_price,
                   i.\`1st_discount\`, i.\`2st_discount\`, i.\`3st_discount\`,
                   i.stock_quantity, i.warehouse_name, legacy_brand.brand_name AS legacy_brand_name,
                   (SELECT COALESCE(SUM(reserved_quantity - released_quantity), 0)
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
                OR i.Item_Code LIKE ?
                OR i.Product_ID LIKE ?
                OR i.Description LIKE ?
                OR legacy_brand.brand_name LIKE ?
                OR EXISTS (
                    SELECT 1 FROM item_oem_parts search_oem
                    WHERE search_oem.item_id = i.id AND search_oem.part_number LIKE ?
                )
            )
            AND (? = '' OR UPPER(i.Description) REGEXP ?)
            AND (? = '' OR i.Item_Code LIKE ?)
            AND (? = '' OR i.Product_ID LIKE ?)
            AND (
                ? = ''
                OR EXISTS (
                    SELECT 1 FROM item_oem_parts part_oem
                    WHERE part_oem.item_id = i.id AND part_oem.part_number LIKE ?
                )
            )
            AND (
                ? IS NULL
                OR legacy_brand.id = ?
                OR EXISTS (
                    SELECT 1 FROM item_oem_parts filter_oem
                    WHERE filter_oem.item_id = i.id AND filter_oem.brand_id = ?
                )
            )
            ORDER BY
                CASE WHEN ? = '' THEN 0 ELSE REGEXP_INSTR(UPPER(i.Description), ?) END,
                i.Description, i.Item_Code
        `;
        const results = await queryAsync(query, [
            q, searchParam, searchParam, searchParam, searchParam, searchParam,
            description, descriptionRegex,
            itemCode, `%${itemCode}%`,
            productId, `%${productId}%`,
            partNumber, `%${partNumber}%`,
            brandId, brandId, brandId,
            description, descriptionRegex
        ]);
        const products = await attachOemMappings(results);
        const items = hasUserAccess(req.user, 'cost_price_access')
            ? products
            : products.map(withoutCost);
        res.json({ items });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Database error" });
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
        const resAgg = await queryAsync("SELECT COALESCE(SUM(reserved_quantity - released_quantity), 0) as res_qty FROM stock_reservations WHERE item_code = ? AND status IN ('RESERVED', 'PARTIALLY_RELEASED')", [itemCode]);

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
        console.error(err);
        res.status(500).json({ error: "Database error", detail: err.message });
    }
});

router.get("/create-table", (req, res) => {
    const query = `
    CREATE TABLE IF NOT EXISTS customers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        customer_code VARCHAR(50) NOT NULL UNIQUE,
        customer_name VARCHAR(100) NOT NULL,
        contact_number VARCHAR(15),
        email VARCHAR(100),
        address VARCHAR(255),
        discount_tier VARCHAR(20) DEFAULT 'None',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`;
    db.query(query, (err) => {
        if (err) return res.send(err.message);
        res.send("Table created!");
    });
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
        console.error("Item recall error:", err);
        res.status(500).json({ success: false, message: "Unable to load item.", detail: err.message });
    }
});

// Generate the next sequential item code from the selected brand code.
router.post("/next-item-code", async (req, res) => {
    const brandCode = typeof req.body.brandCode === "string"
        ? req.body.brandCode.trim().toUpperCase()
        : "";

    if (!brandCode) {
        return res.status(400).json({ error: "Missing required brandCode" });
    }

    try {
        const itemCode = await generateNextItemCode(db.promise(), brandCode);
        return res.json({ itemCode });
    } catch (err) {
        console.error("Item code generation error:", err);
        return res.status(500).json({ error: "Database error while generating item code" });
    }
});

// Save a new item
router.post("/", async (req, res) => {
    const data = req.body;
    const Brand = (data.Brand || '').toUpperCase();
    let Item_Code = (data.itemCode || '').toUpperCase();
    const Description = (data.discription || data.Description || '').toUpperCase();
    const sale_price = parseFloat(data.salePrice) || 0;
    const canAccessCosts = hasUserAccess(req.user, 'cost_price_access');
    const canModifyDiscounts = hasUserAccess(req.user, 'max_disc_modify');
    const mappingsProvided = Array.isArray(data.oemMappings);
    const mappings = mappingsProvided ? data.oemMappings : [];
    if (data.oemMappings !== undefined && !mappingsProvided) {
        return res.status(400).json({ success: false, message: "OEM mappings must be provided as a list." });
    }
    if (!Description || !Brand || !Number.isFinite(sale_price) || sale_price < 0) {
        return res.status(400).json({ success: false, message: "Product name, brand, and a valid selling price are required." });
    }
    if (mappings.some(mapping =>
        !mapping || (!mapping.brandId && !(typeof mapping.brandName === "string" && mapping.brandName.trim()))
        || typeof mapping.partNumber !== "string" || !mapping.partNumber.trim()
    )) {
        return res.status(400).json({ success: false, message: "Each optional OEM mapping must include a brand and part number." });
    }

    const connection = await db.promise().getConnection();
    try {
        await connection.beginTransaction();
        if (!Item_Code) {
            const [brandRows] = await connection.query(
                "SELECT id FROM brands WHERE brand_code = ? FOR UPDATE",
                [Brand]
            );
            if (brandRows.length === 0) {
                await connection.rollback();
                return res.status(400).json({ success: false, message: "Select a valid brand before generating the item code." });
            }
            Item_Code = await generateNextItemCode(connection, Brand);
        }
        const Product_ID = (data.productId || Item_Code).toUpperCase();
        const [existingItems] = await connection.query(
            "SELECT id, Cost, stock_quantity, `1st_discount`, `2st_discount`, `3st_discount` FROM items WHERE Item_Code = ? FOR UPDATE",
            [Item_Code]
        );
        const existing = existingItems[0];
        const Cost = canAccessCosts ? (parseFloat(data.cost) || 0) : (existing?.Cost ?? 0);
        const first_discount = canModifyDiscounts ? (parseFloat(data.discount1) || 0) : (existing?.["1st_discount"] ?? 0);
        const second_discount = canModifyDiscounts ? (parseFloat(data.discount2) || 0) : (existing?.["2st_discount"] ?? 0);
        const third_discount = canModifyDiscounts ? (parseFloat(data.discount3) || 0) : (existing?.["3st_discount"] ?? 0);
        const initialStock = Number(data.initialStock);
        if (!existing && (!Number.isFinite(initialStock) || initialStock < 0)) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "Initial stock must be zero or greater." });
        }
        const resolvedBrands = [];
        for (const mapping of mappings) {
            resolvedBrands.push(await resolveBrand(connection, mapping));
        }
        const query = `
        INSERT INTO items 
        (brand, Item_Code, Product_ID, Description, Cost, sale_price, stock_quantity, warehouse_name, \`1st_discount\`, \`2st_discount\`, \`3st_discount\`)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'Main Warehouse', ?, ?, ?)
        ON DUPLICATE KEY UPDATE
        Product_ID = VALUES(Product_ID),
        Description = VALUES(Description),
        Cost = VALUES(Cost),
        sale_price = VALUES(sale_price),
        brand = VALUES(brand),
        \`1st_discount\` = VALUES(\`1st_discount\`),
        \`2st_discount\` = VALUES(\`2st_discount\`),
        \`3st_discount\` = VALUES(\`3st_discount\`)
    `;

        const values = [
        Brand, Item_Code, Product_ID, Description, Cost, sale_price,
            existing ? existing.stock_quantity : initialStock,
            first_discount, second_discount, third_discount
        ];

        await connection.query(query, values);
        const [savedItems] = await connection.query("SELECT id FROM items WHERE Item_Code = ?", [Item_Code]);
        const itemId = savedItems[0].id;
        if (!existing && initialStock > 0) {
            await connection.query(`
                INSERT INTO stock_movements
                    (item_code, movement_type, quantity_change, quantity_after, reason, reference_id, movement_date)
                VALUES (?, 'opening_stock', ?, ?, 'INITIAL_STOCK', ?, NOW())
            `, [Item_Code, initialStock, initialStock, Item_Code]);
        }
        if (mappingsProvided) {
            await connection.query("DELETE FROM item_oem_parts WHERE item_id = ?", [itemId]);
            for (let index = 0; index < mappings.length; index += 1) {
                const partNumber = mappings[index].partNumber.trim().toUpperCase();
                await connection.query(
                    "INSERT INTO item_oem_parts (item_id, brand_id, part_number) VALUES (?, ?, ?)",
                    [itemId, resolvedBrands[index].id, partNumber]
                );
            }
        }
        await connection.commit();
        res.json({ success: true, message: "Item securely added to database" });
    } catch (err) {
        if (connection.rollback) await connection.rollback();
        if (err.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ success: false, message: "The item code, product ID, or OEM part number is already in use." });
        }
        console.error("Database error while inserting item:", err);
        res.status(500).json({ success: false, message: "Database error", detail: err.message });
    } finally {
        connection.release();
    }
});

export default router;