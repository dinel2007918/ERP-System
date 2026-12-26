import { API_URL } from "../../api";
import { useEffect, useState } from "react";
import { authHeaders } from "../../access";
import "./CustomerReport.css";

type ReportType = "" | "outstanding";

type ReportCriteria = {
    customerName: string;
    salesRepName: string;
    overdueOnly: boolean;
};

function formatAmount(amount: number | string | undefined) {
    return Number(amount || 0).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

export default function CustomerReport() {
    const [reportType, setReportType] = useState<ReportType>("");
    const [customerSearch, setCustomerSearch] = useState("");
    const [customerResults, setCustomerResults] = useState<any[]>([]);
    const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
    const [salesReps, setSalesReps] = useState<any[]>([]);
    const [salesRepId, setSalesRepId] = useState("");
    const [overdueOnly, setOverdueOnly] = useState(false);
    const [invoices, setInvoices] = useState<any[]>([]);
    const [totalOutstanding, setTotalOutstanding] = useState(0);
    const [reportCriteria, setReportCriteria] = useState<ReportCriteria | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (reportType !== "outstanding") return;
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

    const searchCustomers = async (value: string) => {
        setCustomerSearch(value);
        setSelectedCustomer(null);
        if (value.trim().length < 2) {
            setCustomerResults([]);
            return;
        }
        try {
            const response = await fetch(
                `${API_URL}/api/customers/search?q=${encodeURIComponent(value)}`,
                { headers: authHeaders() }
            );
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to search customers.");
            setCustomerResults(Array.isArray(data) ? data : []);
        } catch (searchError) {
            setError(searchError instanceof Error ? searchError.message : "Unable to search customers.");
        }
    };

    const runReport = async () => {
        if (reportType !== "outstanding") {
            setError("Select a report type.");
            return;
        }
        setIsLoading(true);
        setError("");
        const query = new URLSearchParams();
        if (selectedCustomer) query.set("customerId", String(selectedCustomer.id));
        if (salesRepId) query.set("salesRepId", salesRepId);
        if (overdueOnly) query.set("overdueOnly", "true");

        try {
            const response = await fetch(`${API_URL}/api/customer-reports/outstanding?${query}`, {
                headers: authHeaders()
            });
            const data = await response.json();
            if (!response.ok || !data.success) {
                throw new Error(data.message || "Unable to load the outstanding report.");
            }
            setInvoices(data.invoices);
            setTotalOutstanding(data.totalOutstanding);
            setReportCriteria({
                customerName: selectedCustomer
                    ? `${selectedCustomer.customer_code} - ${selectedCustomer.customer_name}`
                    : "All Customers",
                salesRepName: salesRepId
                    ? salesReps.find(rep => String(rep.id) === salesRepId)?.name || "Sales Representative"
                    : "All Sales Representatives",
                overdueOnly
            });
        } catch (reportError) {
            setError(reportError instanceof Error ? reportError.message : "Unable to load the outstanding report.");
        } finally {
            setIsLoading(false);
        }
    };

    const clearCustomer = () => {
        setCustomerSearch("");
        setCustomerResults([]);
        setSelectedCustomer(null);
    };

    return (
        <div className="form-container customer-report-page" style={{ maxWidth: 1400, margin: "auto" }}>
            <h2 className="form-title">Customer Reports</h2>
            <section className="customer-report-selector">
                <label htmlFor="customer-report-type">Report</label>
                <select
                    id="customer-report-type"
                    className="form-input"
                    value={reportType}
                    onChange={event => {
                        setReportType(event.target.value as ReportType);
                        setReportCriteria(null);
                        setError("");
                    }}
                >
                    <option value="">--Select--</option>
                    <option value="outstanding">Customer Outstanding</option>
                </select>
            </section>
            {reportType === "outstanding" && <section className="customer-report-filters">
                <div className="form-group autocomplete-container">
                    <label>Customer (leave blank for all)</label>
                    <div className="customer-report-customer-input">
                        <input
                            className="form-input"
                            value={customerSearch}
                            onChange={event => searchCustomers(event.target.value)}
                            placeholder="Search customer name or code"
                        />
                        {selectedCustomer && <button type="button" className="btn-secondary" onClick={clearCustomer}>All Customers</button>}
                    </div>
                    {customerResults.length > 0 && !selectedCustomer && (
                        <div className="autocomplete-dropdown">
                            {customerResults.map(customer => (
                                <button
                                    type="button"
                                    key={customer.id}
                                    className="autocomplete-item"
                                    onClick={() => {
                                        setSelectedCustomer(customer);
                                        setCustomerSearch(`${customer.customer_code} - ${customer.customer_name}`);
                                        setCustomerResults([]);
                                    }}
                                >
                                    {customer.customer_code} - {customer.customer_name}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
                <div className="form-group">
                    <label>Sales Representative</label>
                    <select className="form-input" value={salesRepId} onChange={event => setSalesRepId(event.target.value)}>
                        <option value="">All Sales Representatives</option>
                        {salesReps.map(rep => (
                            <option key={rep.id} value={rep.id}>{rep.name}</option>
                        ))}
                    </select>
                </div>
                <label className="customer-report-overdue-filter">
                    <input type="checkbox" checked={overdueOnly} onChange={event => setOverdueOnly(event.target.checked)} />
                    Overdue only
                </label>
                <button type="button" className="btn-primary customer-report-run-button" onClick={runReport} disabled={isLoading}>
                    {isLoading ? "Loading..." : "Run Report"}
                </button>
            </section>}
            {error && <div role="alert" className="customer-report-error">{error}</div>}

            {reportCriteria && (
                <section className="customer-report-results">
                    <div className="customer-report-meta">
                        <h3>Customer Outstanding Report</h3>
                        <span>
                            {reportCriteria.customerName}
                            {" · "}{reportCriteria.salesRepName}
                            {reportCriteria.overdueOnly ? " · Overdue only" : " · All outstanding invoices"}
                        </span>
                    </div>
                    <div className="customer-report-table-wrap">
                        <table className="custom-table">
                            <thead>
                                <tr>
                                    <th>Customer</th>
                                    <th>Sales Representative</th>
                                    <th>Invoice Number</th>
                                    <th>Invoice Date</th>
                                    <th>Due Date</th>
                                    <th style={{ textAlign: "right" }}>Original Amount</th>
                                    <th style={{ textAlign: "right" }}>Return Amount</th>
                                    <th style={{ textAlign: "right" }}>Settled / Paid</th>
                                    <th style={{ textAlign: "right" }}>Outstanding</th>
                                </tr>
                            </thead>
                            <tbody>
                                {invoices.map(invoice => (
                                    <tr key={invoice.invoice_id}>
                                        <td>{invoice.customer_name} ({invoice.customer_code})</td>
                                        <td>{invoice.sales_rep_name || "Unknown"}</td>
                                        <td>{invoice.invoice_number}</td>
                                        <td>{new Date(invoice.invoice_date).toLocaleDateString()}</td>
                                        <td>{new Date(invoice.due_date).toLocaleDateString()}</td>
                                        <td style={{ textAlign: "right" }}>{formatAmount(invoice.original_amount)}</td>
                                        <td style={{ textAlign: "right" }}>{formatAmount(invoice.return_amount)}</td>
                                        <td style={{ textAlign: "right" }}>{formatAmount(invoice.paid_amount)}</td>
                                        <td style={{ textAlign: "right", fontWeight: "bold", color: "#b91c1c" }}>{formatAmount(invoice.outstanding_balance)}</td>
                                    </tr>
                                ))}
                                {invoices.length === 0 && (
                                    <tr><td colSpan={9} style={{ textAlign: "center" }}>No outstanding invoices match these filters.</td></tr>
                                )}
                            </tbody>
                            <tfoot>
                                <tr>
                                    <th colSpan={8} style={{ textAlign: "right" }}>Total Outstanding</th>
                                    <th style={{ textAlign: "right" }}>LKR {formatAmount(totalOutstanding)}</th>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                    <p className="customer-report-note">
                        Outstanding is calculated as the original invoice amount minus linked pending/refunded returns and payments or credit-note settlements applied to the invoice.
                    </p>
                    <div className="customer-report-print-row">
                        <button type="button" className="btn-primary customer-report-print-button" onClick={() => window.print()}>
                            Print
                        </button>
                    </div>
                </section>
            )}
        </div>
    );
}
