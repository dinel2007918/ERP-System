import express from "express";
import db from "../dataBase.js";

const router = express.Router();
const promiseDb = db.promise();

function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

router.get("/outstanding", async (req, res) => {
    const { startDate, endDate, customerId, overdueOnly } = req.query;
    if ((startDate && !isValidDate(startDate)) || (endDate && !isValidDate(endDate))) {
        return res.status(400).json({ success: false, message: "Dates must use YYYY-MM-DD format." });
    }
    if (startDate && endDate && startDate > endDate) {
        return res.status(400).json({ success: false, message: "Start date must not be after end date." });
    }
    const parsedCustomerId = customerId ? Number.parseInt(customerId, 10) : null;
    if (customerId && (!Number.isInteger(parsedCustomerId) || parsedCustomerId <= 0)) {
        return res.status(400).json({ success: false, message: "Invalid customer filter." });
    }

    try {
        const [invoices] = await promiseDb.query(`
            SELECT report_rows.*
            FROM (
                SELECT calculated.*,
                       GREATEST(calculated.original_amount - calculated.return_amount - calculated.paid_amount, 0)
                           AS outstanding_balance
                FROM (
                    SELECT i.id AS invoice_id, i.invoice_number, i.invoice_date,
                           c.id AS customer_id, c.customer_code, c.customer_name,
                           i.grand_total AS original_amount,
                           COALESCE(returns.return_amount, 0) AS return_amount,
                           GREATEST(COALESCE(i.amount_paid, 0), 0) AS paid_amount,
                           DATE_ADD(DATE(i.invoice_date), INTERVAL COALESCE(c.credit_period, 0) DAY)
                               AS due_date
                    FROM sales_invoices i
                    JOIN customers c ON c.id = i.customer_id
                    LEFT JOIN (
                        SELECT invoice_id, SUM(total_amount) AS return_amount
                        FROM sales_returns
                        WHERE invoice_id IS NOT NULL AND status IN ('PENDING', 'REFUNDED')
                        GROUP BY invoice_id
                    ) returns ON returns.invoice_id = i.id
                    WHERE i.status = 'POSTED'
                      AND (? IS NULL OR c.id = ?)
                ) calculated
            ) report_rows
            WHERE report_rows.outstanding_balance > 0
              AND (? IS NULL OR DATE(report_rows.invoice_date) >= ?)
              AND (? IS NULL OR DATE(report_rows.invoice_date) <= ?)
              AND (? = 0 OR report_rows.due_date < CURDATE())
            ORDER BY report_rows.due_date ASC, report_rows.invoice_date ASC
        `, [
            parsedCustomerId, parsedCustomerId,
            startDate || null, startDate || null,
            endDate || null, endDate || null,
            overdueOnly === "true" || overdueOnly === "1" ? 1 : 0
        ]);

        const totalOutstanding = invoices.reduce(
            (total, invoice) => total + Number(invoice.outstanding_balance || 0),
            0
        );
        res.json({ success: true, invoices, totalOutstanding });
    } catch (error) {
        console.error("Customer outstanding report error:", error);
        res.status(500).json({ success: false, message: "Unable to build the customer outstanding report." });
    }
});

export default router;
