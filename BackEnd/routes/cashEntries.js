import express from "express";
import db from "../dataBase.js";

const router = express.Router();
const promiseDb = db.promise();

function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

router.get("/", async (req, res) => {
    const { startDate, endDate } = req.query;
    if ((startDate && !isValidDate(startDate)) || (endDate && !isValidDate(endDate))) {
        return res.status(400).json({ success: false, message: "Dates must use YYYY-MM-DD format." });
    }
    if (startDate && endDate && startDate > endDate) {
        return res.status(400).json({ success: false, message: "Start date must not be after end date." });
    }

    try {
        const [entries] = await promiseDb.query(`
            SELECT id, entry_type, category, description, amount, entry_date,
                   payment_method, reference, created_at
            FROM cash_entries
            WHERE (? IS NULL OR entry_date >= ?)
              AND (? IS NULL OR entry_date <= ?)
            ORDER BY entry_date DESC, id DESC
        `, [startDate || null, startDate || null, endDate || null, endDate || null]);
        res.json({ success: true, entries });
    } catch (error) {
        console.error("Cash entry list error:", error);
        res.status(500).json({ success: false, message: "Unable to load cash entries." });
    }
});

router.post("/", async (req, res) => {
    const { entryType, category, description, amount, entryDate, paymentMethod, reference } = req.body || {};
    const normalizedType = typeof entryType === "string" ? entryType.toUpperCase() : "";
    const numericAmount = Number(amount);

    if (!["INCOME", "EXPENSE"].includes(normalizedType)) {
        return res.status(400).json({ success: false, message: "Entry type must be Income or Expense." });
    }
    if (typeof category !== "string" || !category.trim()) {
        return res.status(400).json({ success: false, message: "A category is required." });
    }
    if (typeof description !== "string" || !description.trim()) {
        return res.status(400).json({ success: false, message: "A description is required." });
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return res.status(400).json({ success: false, message: "Amount must be greater than zero." });
    }
    if (!isValidDate(entryDate)) {
        return res.status(400).json({ success: false, message: "A valid entry date is required." });
    }

    try {
        const [result] = await promiseDb.query(`
            INSERT INTO cash_entries
                (entry_type, category, description, amount, entry_date, payment_method, reference, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            normalizedType,
            category.trim(),
            description.trim(),
            numericAmount,
            entryDate,
            typeof paymentMethod === "string" && paymentMethod.trim() ? paymentMethod.trim() : "Cash",
            typeof reference === "string" && reference.trim() ? reference.trim() : null,
            req.user.id
        ]);
        res.status(201).json({ success: true, id: result.insertId, message: "Cash entry recorded." });
    } catch (error) {
        console.error("Cash entry create error:", error);
        res.status(500).json({ success: false, message: "Unable to record cash entry." });
    }
});

export default router;
