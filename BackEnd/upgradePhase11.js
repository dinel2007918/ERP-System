import db from "./dataBase.js";

const promiseDb = db.promise();

async function ensureColumn(table, column, definition) {
    const [columns] = await promiseDb.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
    if (columns.length === 0) {
        await promiseDb.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    }
}

async function getIntegerColumnType(table, column) {
    const [columns] = await promiseDb.query(`
        SELECT COLUMN_TYPE, COLUMN_KEY
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
    `, [table, column]);
    if (columns.length === 0) {
        throw new Error(`Required column ${table}.${column} was not found.`);
    }

    const columnType = columns[0].COLUMN_TYPE;
    if (columns[0].COLUMN_KEY !== "PRI") {
        throw new Error(`Expected ${table}.${column} to be a primary key.`);
    }
    if (!/^(tinyint|smallint|mediumint|int|bigint)(\(\d+\))?( unsigned)?$/i.test(columnType)) {
        throw new Error(`Expected ${table}.${column} to use an integer type; found ${columnType}.`);
    }
    const [tables] = await promiseDb.query(`
        SELECT ENGINE
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
    `, [table]);
    if (tables.length === 0 || tables[0].ENGINE !== "InnoDB") {
        throw new Error(`Expected ${table} to use InnoDB for OEM foreign keys.`);
    }
    return columnType;
}

async function run() {
    try {
        const itemIdType = await getIntegerColumnType("items", "id");
        const brandIdType = await getIntegerColumnType("brands", "id");

        await ensureColumn("items", "warehouse_name", "VARCHAR(120) NOT NULL DEFAULT 'Main Warehouse'");
        await ensureColumn("customer_payments", "settled_at", "DATETIME NULL");
        await ensureColumn("supplier_payments", "settled_at", "DATETIME NULL");
        await ensureColumn("sales_returns", "refunded_at", "DATETIME NULL");

        await promiseDb.query(`
            CREATE TABLE IF NOT EXISTS item_oem_parts (
                id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                item_id ${itemIdType} NOT NULL,
                brand_id ${brandIdType} NOT NULL,
                part_number VARCHAR(120) NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_oem_brand_part (brand_id, part_number),
                KEY idx_oem_item (item_id),
                CONSTRAINT fk_oem_item FOREIGN KEY (item_id)
                    REFERENCES items (id) ON DELETE CASCADE,
                CONSTRAINT fk_oem_brand FOREIGN KEY (brand_id)
                    REFERENCES brands (id) ON DELETE RESTRICT
            ) ENGINE=InnoDB
        `);

        await promiseDb.query(`
            CREATE TABLE IF NOT EXISTS cash_entries (
                id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                entry_type ENUM('INCOME', 'EXPENSE') NOT NULL,
                category VARCHAR(100) NOT NULL,
                description VARCHAR(255) NOT NULL,
                amount DECIMAL(12, 2) NOT NULL,
                entry_date DATE NOT NULL,
                payment_method VARCHAR(40) NOT NULL DEFAULT 'Cash',
                reference VARCHAR(100) NULL,
                created_by INT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                KEY idx_cash_entries_date_type (entry_date, entry_type)
            ) ENGINE=InnoDB
        `);

        console.log("Phase 11 database upgrade completed.");
    } catch (error) {
        console.error("Phase 11 database upgrade failed:", error.message);
        process.exitCode = 1;
    } finally {
        await promiseDb.end();
    }
}

run();
