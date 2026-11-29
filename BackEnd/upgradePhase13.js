import db from "./dataBase.js";

const promiseDb = db.promise();

async function ensureColumn() {
    const [columns] = await promiseDb.query("SHOW COLUMNS FROM sales_invoices LIKE 'shipping_remarks'");
    if (columns.length === 0) {
        await promiseDb.query("ALTER TABLE sales_invoices ADD COLUMN shipping_remarks VARCHAR(255) NULL");
    }
}

async function run() {
    try {
        await ensureColumn();
        await promiseDb.query(`
            UPDATE sales_invoices
            SET shipping_remarks = courier_name
            WHERE shipping_remarks IS NULL AND courier_name IS NOT NULL
        `);
        console.log("Phase 13 shipping remarks upgrade completed.");
    } catch (error) {
        console.error("Phase 13 shipping remarks upgrade failed:", error.message);
        process.exitCode = 1;
    } finally {
        await promiseDb.end();
    }
}

run();
