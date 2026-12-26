import { API_URL } from "../../api";
import { useEffect, useState } from "react";
import { authHeaders } from "../../access";
import "./SalesReport.css";

type ReportRange = "daily" | "weekly" | "monthly" | "custom";
type ReportType = "" | "cash-flow" | "sales-rep";
type PaymentStatus = "ALL" | "PAID" | "UNPAID";

function formatDate(date: Date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function getRange(range: Exclude<ReportRange, "custom">) {
    const today = new Date();
    const end = formatDate(today);
    if (range === "daily") return { startDate: end, endDate: end };

    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (range === "weekly") {
        start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    } else {
        start.setDate(1);
    }
    return { startDate: formatDate(start), endDate: end };
}

function formatAmount(amount: number | string | undefined) {
    return Number(amount || 0).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

export default function SalesReport() {
    const initialRange = getRange("monthly");
    const [reportType, setReportType] = useState<ReportType>("");
    const [range, setRange] = useState<ReportRange>("monthly");
    const [startDate, setStartDate] = useState(initialRange.startDate);
    const [endDate, setEndDate] = useState(initialRange.endDate);
    const [report, setReport] = useState<any>(null);
    const [entries, setEntries] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");
    const [salesReps, setSalesReps] = useState<any[]>([]);
    const [salesRepId, setSalesRepId] = useState("");
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("ALL");
    const [salesRepReport, setSalesRepReport] = useState<any>(null);

    useEffect(() => {
        if (reportType !== "sales-rep") return;
        let isCurrent = true;

        const loadSalesReps = async () => {
            try {
                const response = await fetch(`${API_URL}/api/sales-reports/sales-reps`, {
                    headers: authHeaders()
                });
                const data = await response.json();
                if (!response.ok || !data.success) {
                    throw new Error(data.message || "Unable to load sales representatives.");
                }
                if (isCurrent) setSalesReps(data.salesReps);
            } catch (loadError) {
                if (isCurrent) setError(loadError instanceof Error ? loadError.message : "Unable to load sales representatives.");
            }
        };

        loadSalesReps();
        return () => { isCurrent = false; };
    }, [reportType]);

    const [entryType, setEntryType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
    const [category, setCategory] = useState("");
    const [description, setDescription] = useState("");
    const [amount, setAmount] = useState("");
    const [entryDate, setEntryDate] = useState(formatDate(new Date()));
    const [paymentMethod, setPaymentMethod] = useState("Cash");
    const [reference, setReference] = useState("");

    const loadReport = async () => {
        if (!startDate || !endDate || startDate > endDate) {
            setError("Choose a valid date range.");
            return;
        }

        setIsLoading(true);
        setError("");
        const query = new URLSearchParams({ startDate, endDate });
        try {
            const [reportResponse, entriesResponse] = await Promise.all([
                fetch(`${API_URL}/api/sales-reports/cash-flow?${query}`, {
                    headers: authHeaders()
                }),
                fetch(`${API_URL}/api/cash-entries?${query}`, {
                    headers: authHeaders()
                })
            ]);
            const reportData = await reportResponse.json();
            const entriesData = await entriesResponse.json();
            if (!reportResponse.ok || !reportData.success) {
                throw new Error(reportData.message || "Unable to load the cash flow report.");
            }
            if (!entriesResponse.ok || !entriesData.success) {
                throw new Error(entriesData.message || "Unable to load cash entries.");
            }
            setReport(reportData.report);
            setEntries(entriesData.entries);
        } catch (loadError) {
            setError(loadError instanceof Error ? loadError.message : "Unable to load the report.");
        } finally {
            setIsLoading(false);
        }
    };

    const loadSalesRepReport = async () => {
        if (!startDate || !endDate || startDate > endDate) {
            setError("Choose a valid date range.");
            return;
        }

        setIsLoading(true);
        setError("");
        const query = new URLSearchParams({ startDate, endDate, paymentStatus });
        if (salesRepId) query.set("salesRepId", salesRepId);

        try {
            const response = await fetch(`${API_URL}/api/sales-reports/sales-rep-invoices?${query}`, {
                headers: authHeaders()
            });
            const data = await response.json();
            if (!response.ok || !data.success) {
                throw new Error(data.message || "Unable to load the sales representative report.");
            }
            setSalesRepReport(data);
        } catch (loadError) {
            setError(loadError instanceof Error ? loadError.message : "Unable to load the sales representative report.");
        } finally {
            setIsLoading(false);
        }
    };

    const handleRangeChange = (nextRange: ReportRange) => {
        setRange(nextRange);
        if (nextRange !== "custom") {
            const dates = getRange(nextRange);
            setStartDate(dates.startDate);
            setEndDate(dates.endDate);
        }
    };

    const handleSaveEntry = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setError("");
        try {
            const response = await fetch(`${API_URL}/api/cash-entries`, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...authHeaders() },
                body: JSON.stringify({
                    entryType,
                    category,
                    description,
                    amount,
                    entryDate,
                    paymentMethod,
                    reference
                })
            });
            const data = await response.json();
            if (!response.ok || !data.success) {
                throw new Error(data.message || "Unable to record the entry.");
            }
            setCategory("");
            setDescription("");
            setAmount("");
            setReference("");
            await loadReport();
        } catch (saveError) {
            setError(saveError instanceof Error ? saveError.message : "Unable to record the entry.");
        }
    };

    return (
        <div className="form-container sales-reports-page" style={{ maxWidth: 1400, margin: "auto" }}>
            <h2 className="form-title">Sales Reports</h2>
            <section className="sales-report-selector">
                <label htmlFor="sales-report-type">Report</label>
                <select
                    id="sales-report-type"
                    className="form-input"
                    value={reportType}
                    onChange={event => {
                        setReportType(event.target.value as ReportType);
                        setReport(null);
                        setSalesRepReport(null);
                        setError("");
                    }}
                >
                    <option value="">--Select--</option>
                    <option value="cash-flow">Cash Flow Summary</option>
                    <option value="sales-rep">Sales by Representative</option>
                </select>
            </section>

            {reportType === "cash-flow" && (
                <>
            <h3 className="sales-report-heading">Cash Flow Summary</h3>
            <p style={{ marginBottom: 20, color: "#475569" }}>
                Gross sales and returns are shown for reference. Cash totals use collected receipts and paid outflows,
                so sales are not counted a second time when their payments arrive.
            </p>

            <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", alignItems: "end" }}>
                <div className="form-group">
                    <label>Period</label>
                    <select className="form-input" value={range} onChange={event => handleRangeChange(event.target.value as ReportRange)}>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                        <option value="custom">Custom</option>
                    </select>
                </div>
                <div className="form-group">
                    <label>From</label>
                    <input className="form-input" type="date" value={startDate} onChange={event => { setRange("custom"); setStartDate(event.target.value); }} />
                </div>
                <div className="form-group">
                    <label>To</label>
                    <input className="form-input" type="date" value={endDate} onChange={event => { setRange("custom"); setEndDate(event.target.value); }} />
                </div>
                <button className="btn-primary" type="button" onClick={loadReport} disabled={isLoading}>
                    {isLoading ? "Loading..." : "Run Report"}
                </button>
            </div>

            {error && <div role="alert" style={{ color: "#b91c1c", margin: "12px 0" }}>{error}</div>}

            {report && (
                <>
                    <div className="summary-cards" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 14, margin: "20px 0" }}>
                        <Metric label="Gross Sales (reference)" value={report.grossSales} />
                        <Metric label="Sales Returns (reference)" value={report.salesReturns} />
                        <Metric label="Customer Receipts" value={report.customerPaymentsReceived} />
                        <Metric label="Other Income" value={report.otherIncome} />
                        <Metric label="Total Cash Inflows" value={report.totalIncome} />
                        <Metric label="Supplier Payments" value={report.supplierPayments} />
                        <Metric label="Cash Refunds" value={report.cashRefunds} />
                        <Metric label="Operating Expenses" value={report.operatingExpenses} />
                        <Metric label="Total Cash Outflows" value={report.totalOutgoings} />
                        <Metric label="Net Cash Flow" value={report.netCashFlow} emphasize />
                    </div>

                    <h3 style={{ margin: "28px 0 12px" }}>Other Income & Operating Expenses</h3>
                    <form onSubmit={handleSaveEntry} className="premium-form" style={{ padding: 18, background: "#f8fafc", borderRadius: 8 }}>
                        <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
                            <div className="form-group">
                                <label>Entry Type</label>
                                <select className="form-input" value={entryType} onChange={event => setEntryType(event.target.value as "INCOME" | "EXPENSE")}>
                                    <option value="EXPENSE">Operating Expense</option>
                                    <option value="INCOME">Other Income</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>Category</label>
                                <input className="form-input" value={category} onChange={event => setCategory(event.target.value)} required />
                            </div>
                            <div className="form-group">
                                <label>Description</label>
                                <input className="form-input" value={description} onChange={event => setDescription(event.target.value)} required />
                            </div>
                            <div className="form-group">
                                <label>Amount</label>
                                <input className="form-input" type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} required />
                            </div>
                            <div className="form-group">
                                <label>Date Paid / Received</label>
                                <input className="form-input" type="date" value={entryDate} onChange={event => setEntryDate(event.target.value)} required />
                            </div>
                            <div className="form-group">
                                <label>Payment Method</label>
                                <select className="form-input" value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}>
                                    <option>Cash</option>
                                    <option>Bank Transfer</option>
                                    <option>Cheque</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label>Reference (optional)</label>
                                <input className="form-input" value={reference} onChange={event => setReference(event.target.value)} />
                            </div>
                        </div>
                        <button className="btn-primary" type="submit">Record Entry</button>
                    </form>

                    <h3 style={{ margin: "28px 0 12px" }}>Manual Cash Entries</h3>
                    <div style={{ overflowX: "auto" }}>
                        <table className="custom-table">
                            <thead>
                                <tr><th>Date</th><th>Type</th><th>Category</th><th>Description</th><th>Method</th><th>Reference</th><th style={{ textAlign: "right" }}>Amount</th></tr>
                            </thead>
                            <tbody>
                                {entries.map(entry => (
                                    <tr key={entry.id}>
                                        <td>{new Date(entry.entry_date).toLocaleDateString()}</td>
                                        <td>{entry.entry_type}</td>
                                        <td>{entry.category}</td>
                                        <td>{entry.description}</td>
                                        <td>{entry.payment_method}</td>
                                        <td>{entry.reference || "-"}</td>
                                        <td style={{ textAlign: "right" }}>{formatAmount(entry.amount)}</td>
                                    </tr>
                                ))}
                                {entries.length === 0 && <tr><td colSpan={7} style={{ textAlign: "center" }}>No manual entries for this period.</td></tr>}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
                </>
            )}

            {reportType === "sales-rep" && (
                <section className="sales-rep-report">
                    <div className="sales-rep-filters">
                        <div className="form-group">
                            <label>Sales Representative</label>
                            <select className="form-input" value={salesRepId} onChange={event => setSalesRepId(event.target.value)}>
                                <option value="">All Sales Representatives</option>
                                {salesReps.map(rep => (
                                    <option key={rep.id} value={rep.id}>{rep.name}</option>
                                ))}
                            </select>
                        </div>
                        <div className="form-group">
                            <label>Period</label>
                            <select className="form-input" value={range} onChange={event => handleRangeChange(event.target.value as ReportRange)}>
                                <option value="daily">Daily</option>
                                <option value="weekly">Weekly</option>
                                <option value="monthly">Monthly</option>
                                <option value="custom">Custom</option>
                            </select>
                        </div>
                        <div className="form-group">
                            <label>From</label>
                            <input className="form-input" type="date" value={startDate} onChange={event => { setRange("custom"); setStartDate(event.target.value); }} />
                        </div>
                        <div className="form-group">
                            <label>To</label>
                            <input className="form-input" type="date" value={endDate} onChange={event => { setRange("custom"); setEndDate(event.target.value); }} />
                        </div>
                        <div className="form-group">
                            <label>Invoice Payment</label>
                            <select className="form-input" value={paymentStatus} onChange={event => setPaymentStatus(event.target.value as PaymentStatus)}>
                                <option value="ALL">All Invoices</option>
                                <option value="PAID">Paid</option>
                                <option value="UNPAID">Non-paid / Balance Due</option>
                            </select>
                        </div>
                        <button className="btn-primary" type="button" onClick={loadSalesRepReport} disabled={isLoading}>
                            {isLoading ? "Loading..." : "Run Report"}
                        </button>
                    </div>

                    {error && <div role="alert" className="sales-report-error">{error}</div>}

                    {salesRepReport && (
                        <div className="sales-rep-results">
                            <div className="sales-rep-report-meta">
                                <h3>Sales by Representative</h3>
                                <span>
                                    {salesRepReport.dateRange.startDate} – {salesRepReport.dateRange.endDate}
                                    {salesRepReport.salesRepId
                                        ? ` · ${salesReps.find(rep => Number(rep.id) === Number(salesRepReport.salesRepId))?.name || "Sales Representative"}`
                                        : " · All Sales Representatives"}
                                    {salesRepReport.paymentStatus !== "ALL"
                                        ? ` · ${salesRepReport.paymentStatus === "PAID" ? "Paid" : "Non-paid"}`
                                        : " · All invoices"}
                                </span>
                            </div>
                            <div className="sales-rep-table-wrap">
                                <table className="custom-table">
                                    <thead>
                                        <tr>
                                            <th>Date</th>
                                            <th>Invoice Number</th>
                                            <th>Customer</th>
                                            <th>Sales Representative</th>
                                            <th>Payment Status</th>
                                            <th style={{ textAlign: "right" }}>Amount (LKR)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {salesRepReport.invoices.map((invoice: any) => (
                                            <tr key={invoice.id}>
                                                <td>{new Date(invoice.invoice_date).toLocaleDateString()}</td>
                                                <td>{invoice.invoice_number}</td>
                                                <td>{invoice.customer_name || "-"}</td>
                                                <td>{invoice.sales_rep_name}</td>
                                                <td>{Number(invoice.balance_due) > 0 ? "Non-paid" : "Paid"}</td>
                                                <td style={{ textAlign: "right" }}>{formatAmount(invoice.amount)}</td>
                                            </tr>
                                        ))}
                                        {salesRepReport.invoices.length === 0 && (
                                            <tr><td colSpan={6} style={{ textAlign: "center" }}>No invoices match these filters.</td></tr>
                                        )}
                                    </tbody>
                                    <tfoot>
                                        <tr>
                                            <th colSpan={5} style={{ textAlign: "right" }}>Total</th>
                                            <th style={{ textAlign: "right" }}>LKR {formatAmount(salesRepReport.totalAmount)}</th>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                            <div className="sales-report-print-row">
                                <button type="button" className="btn-primary sales-report-print-button" onClick={() => window.print()}>
                                    Print
                                </button>
                            </div>
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}

function Metric({ label, value, emphasize = false }: { label: string; value: number; emphasize?: boolean }) {
    return (
        <div style={{ padding: 16, background: emphasize ? "#ecfdf5" : "#f8fafc", border: `1px solid ${emphasize ? "#86efac" : "#e2e8f0"}`, borderRadius: 8 }}>
            <div style={{ color: "#64748b", fontSize: 13 }}>{label}</div>
            <strong style={{ display: "block", marginTop: 6, color: emphasize ? "#047857" : "#0f172a", fontSize: 20 }}>
                LKR {formatAmount(value)}
            </strong>
        </div>
    );
}
