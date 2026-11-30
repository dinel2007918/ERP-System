import { API_URL } from "../../api";
import { useState } from "react";
import { authHeaders } from "../../access";

function formatAmount(amount: number | string | undefined) {
    return Number(amount || 0).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

export default function CustomerReport() {
    const [customerSearch, setCustomerSearch] = useState("");
    const [customerResults, setCustomerResults] = useState<any[]>([]);
    const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [overdueOnly, setOverdueOnly] = useState(false);
    const [invoices, setInvoices] = useState<any[]>([]);
    const [totalOutstanding, setTotalOutstanding] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");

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
        if (startDate && endDate && startDate > endDate) {
            setError("Start date must not be after end date.");
            return;
        }
        setIsLoading(true);
        setError("");
        const query = new URLSearchParams();
        if (startDate) query.set("startDate", startDate);
        if (endDate) query.set("endDate", endDate);
        if (selectedCustomer) query.set("customerId", String(selectedCustomer.id));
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
        <div className="form-container" style={{ maxWidth: 1400, margin: "auto" }}>
            <h2 className="form-title">Customer Outstanding Report</h2>
            <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", alignItems: "end" }}>
                <div className="form-group autocomplete-container">
                    <label>Customer (leave blank for all)</label>
                    <div style={{ display: "flex", gap: 8 }}>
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
                    <label>Invoice Date From</label>
                    <input className="form-input" type="date" value={startDate} onChange={event => setStartDate(event.target.value)} />
                </div>
                <div className="form-group">
                    <label>Invoice Date To</label>
                    <input className="form-input" type="date" value={endDate} onChange={event => setEndDate(event.target.value)} />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 10 }}>
                    <input type="checkbox" checked={overdueOnly} onChange={event => setOverdueOnly(event.target.checked)} />
                    Overdue only
                </label>
                <button type="button" className="btn-primary" onClick={runReport} disabled={isLoading}>
                    {isLoading ? "Loading..." : "Run Report"}
                </button>
            </div>
            {error && <div role="alert" style={{ color: "#b91c1c", margin: "12px 0" }}>{error}</div>}

            <div style={{ display: "flex", justifyContent: "flex-end", margin: "18px 0 10px", fontSize: 18 }}>
                <strong>Total Outstanding: LKR {formatAmount(totalOutstanding)}</strong>
            </div>
            <div style={{ overflowX: "auto" }}>
                <table className="custom-table">
                    <thead>
                        <tr>
                            <th>Customer</th>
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
                            <tr><td colSpan={8} style={{ textAlign: "center", padding: 24 }}>No outstanding invoices match these filters.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>
            <p style={{ marginTop: 12, color: "#64748b", fontSize: 13 }}>
                Outstanding is calculated as the original invoice amount minus linked pending/refunded returns and payments or credit-note settlements applied to the invoice.
            </p>
        </div>
    );
}
