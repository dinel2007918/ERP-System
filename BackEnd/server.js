import express from "express";
import cors from "cors";

import brandsRouter from "./routes/brand.js";
import group_codeRouter from "./routes/group_code.js";
import type_codeRouter from "./routes/type_code.js";
import itemRouter from "./routes/item.js";
import customerRouter from "./routes/customer.js";
import stockRouter from "./routes/stock.js";
import salesOrderRouter from "./routes/salesOrder.js";
import salesInvoiceRouter from "./routes/salesInvoice.js";
import salesReturnRouter from "./routes/salesReturn.js";
import paymentsRouter from "./routes/payments.js";
import purchaseInvoiceRouter from "./routes/purchaseInvoice.js";
import supplierRouter from "./routes/supplier.js";
import purchaseReturnRouter from "./routes/purchaseReturn.js";
import usersRouter from "./routes/users.js";
import dashboardRouter from "./routes/dashboard.js";
import salesReportRouter from "./routes/salesReport.js";
import customerReportRouter from "./routes/customerReport.js";
import cashEntriesRouter from "./routes/cashEntries.js";

import { authenticateToken } from "./authMiddleware.js";

const app = express();

const allowedOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://erp-system-lake-eta.vercel.app",
    "https://erp-system-git-master-dinel2007918s-projects.vercel.app"
];

app.use(cors({
    origin: (origin, callback) => {
        const isLocalDevelopmentOrigin =
            process.env.NODE_ENV !== "production" &&
            /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || "");

        if (!origin || allowedOrigins.includes(origin) || isLocalDevelopmentOrigin) {
            callback(null, true);
        } else {
            callback(new Error("Origin not allowed by CORS"));
        }
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true
}));

app.options(/.*/, cors());
app.use(express.json());
app.get("/", (req, res) => {
    res.send("api is running");
});

// Protect all /api endpoints natively (except login handled inside middleware logic)
app.use("/api", authenticateToken);

app.use("/api/users", usersRouter);
app.use("/api/brands", brandsRouter);
app.use("/api/type_code", type_codeRouter);
app.use("/api/group_code", group_codeRouter);
app.use("/api/newItem", itemRouter);
app.use("/api/customers", customerRouter);
app.use("/api/stock", stockRouter);
app.use("/api/sales-orders", salesOrderRouter);
app.use("/api/sales-invoices", salesInvoiceRouter);
app.use("/api/sales-returns", salesReturnRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/purchase-invoices", purchaseInvoiceRouter);
app.use("/api/suppliers", supplierRouter);
app.use("/api/purchase-returns", purchaseReturnRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/sales-reports", salesReportRouter);
app.use("/api/customer-reports", customerReportRouter);
app.use("/api/cash-entries", cashEntriesRouter);
// ...one app.use per route file

const PORT = process.env.PORT || 5005;

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));