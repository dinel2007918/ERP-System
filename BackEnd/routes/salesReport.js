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

export default router;
