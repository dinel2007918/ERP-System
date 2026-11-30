import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import mysql from "mysql2";

// Load BackEnd/.env before the pool is created. Node 20.12+ ships process.loadEnvFile;
// older runtimes fall back to a minimal KEY=VALUE parser.
const envPath = fileURLToPath(new URL("./.env", import.meta.url));
if (existsSync(envPath) && !process.env.DB_PASSWORD) {
    if (typeof process.loadEnvFile === "function") {
        process.loadEnvFile(envPath);
    } else {
        for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
            const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
            if (!match) continue;
            const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
            if (process.env[match[1]] === undefined) process.env[match[1]] = value;
        }
    }
}

const REQUIRED = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];
const missing = REQUIRED.filter((key) => process.env[key] === undefined);

if (missing.length > 0) {
    throw new Error(
        `Missing database configuration: ${missing.join(", ")}. ` +
        "Copy BackEnd/.env.example to BackEnd/.env and fill in the values."
    );
}

const sslCa = process.env.DB_SSL_CA?.trim();
if (process.env.NODE_ENV === "production" && !sslCa) {
    throw new Error("DB_SSL_CA is required for secure production database connections.");
}

const db = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: Number(process.env.DB_PORT || (sslCa ? 4000 : 3306)),
    ...(sslCa ? { ssl: { ca: sslCa, rejectUnauthorized: true } } : {}),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

export default db;
