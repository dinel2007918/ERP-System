import express from "express";
import db from "../dataBase.js";

const router = express.Router();
const promiseDb = db.promise();

router.get("/outstanding", async (req, res) => {
    const { customerId, salesRepId, overdueOnly } = req.query;
    const parsedCustomerId = customerId ? Number.parseInt(customerId, 10) : null;
    if (customerId && (!Number.isInteger(parsedCustomerId) || parsedCustomerId <= 0)) {
        return res.status(400).json({ success: false, message: "Invalid customer filter." });
    }
    const parsedSalesRepId = salesRepId ? Number.parseInt(salesRepId, 10) : null;
    if (salesRepId && (!Number.isInteger(parsedSalesRepId) || parsedSalesRepId <= 0)) {
        return res.status(400).json({ success: false, message: "Invalid sales representative." });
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
                           COALESCE(
                               NULLIF(order_rep.full_name, ''), order_rep.username,
                               NULLIF(invoice_rep.full_name, ''), invoice_rep.username,
                               'Unknown'
                           ) AS sales_rep_name,
                           i.grand_total AS original_amount,
                           COALESCE(returns.return_amount, 0) AS return_amount,
                           GREATEST(COALESCE(i.amount_paid, 0), 0) AS paid_amount,
                           DATE_ADD(DATE(i.invoice_date), INTERVAL COALESCE(c.credit_period, 0) DAY)
                               AS due_date
                    FROM sales_invoices i
                    JOIN customers c ON c.id = i.customer_id
                    LEFT JOIN sales_orders so ON so.id = i.sales_order_id
                    LEFT JOIN users order_rep
                        ON order_rep.id = CASE
                            WHEN so.created_by REGEXP '^[0-9]+$' THEN CAST(so.created_by AS UNSIGNED)
                            ELSE NULL
                        END
                    LEFT JOIN users invoice_rep ON invoice_rep.id = i.created_by
                    LEFT JOIN (
                        SELECT invoice_id, SUM(total_amount) AS return_amount
                        FROM sales_returns
                        WHERE invoice_id IS NOT NULL AND status IN ('PENDING', 'REFUNDED')
                        GROUP BY invoice_id
                    ) returns ON returns.invoice_id = i.id
                    WHERE i.status = 'POSTED'
                      AND (? IS NULL OR c.id = ?)
                      AND (? IS NULL OR COALESCE(order_rep.id, invoice_rep.id) = ?)
                ) calculated
            ) report_rows
            WHERE report_rows.outstanding_balance > 0
              AND (? = 0 OR report_rows.due_date < CURDATE())
            ORDER BY report_rows.due_date ASC, report_rows.invoice_date ASC
        `, [
            parsedCustomerId, parsedCustomerId,
            parsedSalesRepId, parsedSalesRepId,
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
