import express from "express";
import db from "../dataBase.js";

const router = express.Router();

router.post("/open", async (req, res) => {
    const { itemCode: rawItemCode, quantity, reason } = req.body || {};
    const itemCode = typeof rawItemCode === "string" ? rawItemCode.trim() : "";
    const qtyToAdd = typeof quantity === "number"
        ? quantity
        : typeof quantity === "string" && quantity.trim()
            ? Number(quantity)
            : Number.NaN;
    const movementReason = typeof reason === "string" ? reason.trim() : "";

    if (!itemCode || itemCode.length > 30) {
        return res.status(400).json({ success: false, message: "A valid Item Code is required." });
    }
    if (!Number.isFinite(qtyToAdd) || qtyToAdd <= 0 || qtyToAdd > 9999999999.99) {
        return res.status(400).json({ success: false, message: "Quantity must be a valid positive amount." });
    }
    if (movementReason.length > 255) {
        return res.status(400).json({ success: false, message: "Reason must be 255 characters or fewer." });
    }

    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();

        const [items] = await connection.query(
            "SELECT stock_quantity FROM items WHERE Item_Code = ? FOR UPDATE",
            [itemCode]
        );
        if (items.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: "Item not found" });
        }

        const currentQty = parseFloat(items[0].stock_quantity) || 0;
        const newQty = currentQty + qtyToAdd;
        if (!Number.isFinite(newQty) || newQty > 9999999999.99) {
            await connection.rollback();
            return res.status(400).json({ success: false, message: "Updated stock exceeds the supported quantity." });
        }

        await connection.query(
            "UPDATE items SET stock_quantity = ? WHERE Item_Code = ?",
            [newQty, itemCode]
        );

        await connection.query(`
            INSERT INTO stock_movements 
            (item_code, movement_type, quantity_change, quantity_after, reason, movement_date)
            VALUES (?, 'opening_stock', ?, ?, ?, NOW())
        `, [itemCode, qtyToAdd, newQty, movementReason || "Opening Balance/Adjustment"]);

        await connection.commit();
        res.json({ success: true, message: "Opening stock added successfully!", newQuantity: newQty });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error("Open stock rollback failed:", rollbackError.code || "UNKNOWN");
            }
        }
        console.error("Open stock update failed:", error.code || "UNKNOWN");
        res.status(500).json({ success: false, message: "Unable to update stock." });
    } finally {
        if (connection) connection.release();
    }
});

export default router;
