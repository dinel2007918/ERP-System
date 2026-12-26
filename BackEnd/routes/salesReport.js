import express from "express";
import db from "../dataBase.js";

const router = express.Router();
const promiseDb = db.promise();

function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

router.get("/cash-flow", async (req, res) => {
    const { startDate, endDate } = req.query;
    if (!isValidDate(startDate) || !isValidDate(endDate)) {
        return res.status(400).json({ success: false, message: "A valid start and end date are required." });
    }
    if (startDate > endDate) {
        return res.status(400).json({ success: false, message: "Start date must not be after end date." });
    }

    try {
        const [[sales]] = await promiseDb.query(`
            SELECT COALESCE(SUM(grand_total), 0) AS total
            FROM sales_invoices
            WHERE status = 'POSTED' AND DATE(invoice_date) BETWEEN ? AND ?
        `, [startDate, endDate]);
        const [[invoiceReceipts]] = await promiseDb.query(`
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM payments
            WHERE type = 'CUSTOMER' AND DATE(payment_date) BETWEEN ? AND ?
        `, [startDate, endDate]);
        const [[customerReceipts]] = await promiseDb.query(`
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM customer_payments
            WHERE status IN ('CLEARED', 'COMPLETED')
              AND DATE(COALESCE(settled_at, created_at)) BETWEEN ? AND ?
        `, [startDate, endDate]);
        const [[supplierPayments]] = await promiseDb.query(`
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM supplier_payments
            WHERE status IN ('CLEARED', 'COMPLETED')
              AND DATE(COALESCE(settled_at, created_at)) BETWEEN ? AND ?
        `, [startDate, endDate]);
        const [[cashRefunds]] = await promiseDb.query(`
            SELECT COALESCE(SUM(total_amount), 0) AS total
            FROM sales_returns
            WHERE status = 'REFUNDED'
              AND DATE(COALESCE(refunded_at, return_date)) BETWEEN ? AND ?
        `, [startDate, endDate]);
        const [[salesReturns]] = await promiseDb.query(`
            SELECT COALESCE(SUM(total_amount), 0) AS total
            FROM sales_returns
            WHERE status <> 'REJECTED' AND DATE(return_date) BETWEEN ? AND ?
        `, [startDate, endDate]);
        const [[manualEntries]] = await promiseDb.query(`
            SELECT
                COALESCE(SUM(CASE WHEN entry_type = 'INCOME' THEN amount ELSE 0 END), 0) AS other_income,
                COALESCE(SUM(CASE WHEN entry_type = 'EXPENSE' THEN amount ELSE 0 END), 0) AS operating_expenses
            FROM cash_entries
            WHERE entry_date BETWEEN ? AND ?
        `, [startDate, endDate]);

        const customerPaymentsReceived =
            Number(invoiceReceipts.total) + Number(customerReceipts.total);
        const otherIncome = Number(manualEntries.other_income);
        const totalIncome = customerPaymentsReceived + otherIncome;
        const totalOutgoings =
            Number(supplierPayments.total)
            + Number(cashRefunds.total)
            + Number(manualEntries.operating_expenses);

        res.json({
            success: true,
            dateRange: { startDate, endDate },
            report: {
                grossSales: Number(sales.total),
                salesReturns: Number(salesReturns.total),
                customerPaymentsReceived,
                otherIncome,
                supplierPayments: Number(supplierPayments.total),
                cashRefunds: Number(cashRefunds.total),
                operatingExpenses: Number(manualEntries.operating_expenses),
                totalIncome,
                totalOutgoings,
                netCashFlow: totalIncome - totalOutgoings
            }
        });
    } catch (error) {
        console.error("Cash flow report error:", error);
        res.status(500).json({ success: false, message: "Unable to build the cash flow report." });
    }
});

router.get("/sales-reps", async (req, res) => {
    try {
        const [salesReps] = await promiseDb.query(`
            SELECT u.id, COALESCE(NULLIF(u.full_name, ''), u.username) AS name
            FROM users u
            JOIN roles r ON r.id = u.role_id
            WHERE LOWER(REPLACE(TRIM(r.role_name), ' ', '')) IN ('salesrep', 'salesrepresentative')
            ORDER BY COALESCE(NULLIF(u.full_name, ''), u.username), u.username
        `);
        res.json({ success: true, salesReps });
    } catch (error) {
        console.error("Sales representative list error:", error);
        res.status(500).json({ success: false, message: "Unable to load sales representatives." });
    }
});

router.get("/sales-rep-invoices", async (req, res) => {
    const { startDate, endDate, salesRepId, paymentStatus = "ALL" } = req.query;
    if (!isValidDate(startDate) || !isValidDate(endDate)) {
        return res.status(400).json({ success: false, message: "A valid start and end date are required." });
    }
    if (startDate > endDate) {
        return res.status(400).json({ success: false, message: "Start date must not be after end date." });
    }
    if (!["ALL", "PAID", "UNPAID"].includes(paymentStatus)) {
        return res.status(400).json({ success: false, message: "Payment status must be ALL, PAID, or UNPAID." });
    }

    const parsedSalesRepId = salesRepId ? Number.parseInt(salesRepId, 10) : null;
    if (salesRepId && (!Number.isInteger(parsedSalesRepId) || parsedSalesRepId <= 0)) {
        return res.status(400).json({ success: false, message: "Invalid sales representative." });
    }

    try {
        const [invoices] = await promiseDb.query(`
            SELECT i.id, i.invoice_number, i.invoice_date, i.grand_total AS amount,
                   GREATEST(COALESCE(i.amount_paid, 0), 0) AS amount_paid,
                   GREATEST(i.grand_total - COALESCE(i.amount_paid, 0), 0) AS balance_due,
                   c.customer_name,
                   COALESCE(order_rep.id, invoice_rep.id) AS sales_rep_id,
                   COALESCE(
                       NULLIF(order_rep.full_name, ''), order_rep.username,
                       NULLIF(invoice_rep.full_name, ''), invoice_rep.username,
                       'Unknown'
                   ) AS sales_rep_name
            FROM sales_invoices i
            LEFT JOIN customers c ON c.id = i.customer_id
            LEFT JOIN sales_orders so ON so.id = i.sales_order_id
            LEFT JOIN users order_rep
                ON order_rep.id = CASE
                    WHEN so.created_by REGEXP '^[0-9]+$' THEN CAST(so.created_by AS UNSIGNED)
                    ELSE NULL
                END
            LEFT JOIN users invoice_rep ON invoice_rep.id = i.created_by
            WHERE i.status = 'POSTED'
              AND DATE(i.invoice_date) BETWEEN ? AND ?
              AND (? IS NULL OR COALESCE(order_rep.id, invoice_rep.id) = ?)
              AND (
                    ? = 'ALL'
                    OR (? = 'PAID' AND i.grand_total - COALESCE(i.amount_paid, 0) <= 0)
                    OR (? = 'UNPAID' AND i.grand_total - COALESCE(i.amount_paid, 0) > 0)
              )
            ORDER BY i.invoice_date, i.invoice_number
        `, [
            startDate, endDate,
            parsedSalesRepId, parsedSalesRepId,
            paymentStatus, paymentStatus, paymentStatus
        ]);

        const totalAmount = invoices.reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
        res.json({
            success: true,
            dateRange: { startDate, endDate },
            paymentStatus,
            salesRepId: parsedSalesRepId,
            invoices,
            totalAmount
        });
    } catch (error) {
        console.error("Sales representative invoice report error:", error);
        res.status(500).json({ success: false, message: "Unable to build the sales representative report." });
    }
});

export default router;
