import db from "./dataBase.js";

const promiseDb = db.promise();

async function dropItemColumn(column) {
    const [columns] = await promiseDb.query(`
        SELECT COLUMN_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'items'
          AND COLUMN_NAME = ?
    `, [column]);

    if (columns.length === 0) {
        console.log(`items.${column} is already absent.`);
        return;
    }

    const [foreignKeys] = await promiseDb.query(`
        SELECT DISTINCT CONSTRAINT_NAME
        FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'items'
          AND COLUMN_NAME = ?
          AND REFERENCED_TABLE_NAME IS NOT NULL
    `, [column]);

    for (const { CONSTRAINT_NAME: constraintName } of foreignKeys) {
        const escapedConstraint = constraintName.replace(/`/g, "``");
        await promiseDb.query(`ALTER TABLE items DROP FOREIGN KEY \`${escapedConstraint}\``);
    }

    await promiseDb.query(`ALTER TABLE items DROP COLUMN \`${column}\``);
    console.log(`Dropped items.${column}.`);
}

async function run() {
    try {
        await dropItemColumn("Group_code");
        await dropItemColumn("Type_code");
        console.log("Phase 12 database upgrade completed.");
    } catch (error) {
        console.error("Phase 12 database upgrade failed:", error.message);
        process.exitCode = 1;
    } finally {
        await promiseDb.end();
    }
}

run();
