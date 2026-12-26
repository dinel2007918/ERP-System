import { API_URL } from "../../api";
import { useEffect, useMemo, useState } from "react";
import { authHeaders } from "../../access";

type ShippingInvoice = {
    id: number;
    customer_id: number | null;
    customer_name: string | null;
    invoice_number: string;
    date: string;
    grand_total: number | string;
    shipping_method: string | null;
    shipping_remarks: string | null;
};

type InvoiceItem = {
    item_code: string;
    item_name: string | null;
    quantity: number | string;
    unit_price: number | string;
    discount: number | string;
    line_total: number | string;
};

type InvoiceDetails = {
    id: number;
    invoice_number: string;
    invoice_date: string;
    customer_name: string | null;
    items: InvoiceItem[];
};

type WarehousePickItem = {
    item_code: string;
    item_name: string;
    quantity: number;
    invoice_numbers: string[];
};

type CustomerInvoiceGroup = {
    key: string;
    customerName: string;
    invoices: ShippingInvoice[];
};

export default function ToShip() {
    const [invoices, setInvoices] = useState<ShippingInvoice[]>([]);
    const [loading, setLoading] = useState(true);
    const [savingId, setSavingId] = useState<number | null>(null);
    const [printingCustomerKey, setPrintingCustomerKey] = useState<string | null>(null);
    const [printInvoices, setPrintInvoices] = useState<InvoiceDetails[]>([]);

    const warehouseItems = useMemo(() => {
        const items = new Map<string, WarehousePickItem>();
        printInvoices.forEach(invoice => {
            (Array.isArray(invoice.items) ? invoice.items : []).forEach(item => {
                const pickItem = items.get(item.item_code) || {
                    item_code: item.item_code,
                    item_name: item.item_name || "",
                    quantity: 0,
                    invoice_numbers: []
                };
                pickItem.quantity += Number(item.quantity) || 0;
                if (!pickItem.invoice_numbers.includes(invoice.invoice_number)) {
                    pickItem.invoice_numbers.push(invoice.invoice_number);
                }
                items.set(item.item_code, pickItem);
            });
        });
        return Array.from(items.values()).sort((first, second) => first.item_code.localeCompare(second.item_code));
    }, [printInvoices]);

    const customerGroups = useMemo(() => {
        const groups = new Map<string, CustomerInvoiceGroup>();
        invoices.forEach(invoice => {
            const key = invoice.customer_id == null
                ? `unknown:${invoice.customer_name || "Customer"}`
                : String(invoice.customer_id);
            const group = groups.get(key) || {
                key,
                customerName: invoice.customer_name || "Unknown customer",
                invoices: []
            };
            group.invoices.push(invoice);
            groups.set(key, group);
        });
        return Array.from(groups.values());
    }, [invoices]);

    const loadInvoices = async () => {
        setLoading(true);
        try {
            const response = await fetch(`${API_URL}/api/sales-invoices/shipping`, {
                headers: authHeaders()
            });
            const data = await response.json();
            if (data.success) setInvoices(data.invoices);
            else alert(data.message || "Failed to load invoices to ship.");
        } catch {
            alert("Network error loading invoices to ship.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { loadInvoices(); }, []);

    useEffect(() => {
        if (printInvoices.length === 0) return;
        const clearPrintInvoices = () => setPrintInvoices([]);
        window.addEventListener("afterprint", clearPrintInvoices);
        const printTimer = window.setTimeout(() => window.print(), 100);
        return () => {
            window.clearTimeout(printTimer);
            window.removeEventListener("afterprint", clearPrintInvoices);
        };
    }, [printInvoices]);

    const updateInvoice = async (invoice: ShippingInvoice) => {
        setSavingId(invoice.id);
        try {
            const response = await fetch(`${API_URL}/api/sales-invoices/${invoice.id}/shipping`, {
                method: "PUT",
                headers: { "Content-Type": "application/json", ...authHeaders() },
                body: JSON.stringify({
                    shippingMethod: invoice.shipping_method,
                    shippingRemarks: invoice.shipping_remarks,
                    shippingStatus: "SHIPPED"
                })
            });
            const data = await response.json();
            if (!data.success) {
                alert(data.message || "Failed to update shipping status.");
                return;
            }
            setInvoices(current => current.filter(item => item.id !== invoice.id));
        } catch {
            alert("Network error updating shipping status.");
        } finally {
            setSavingId(null);
        }
    };

    const printCustomerInvoices = async (group: CustomerInvoiceGroup) => {
        setPrintingCustomerKey(group.key);
        try {
            const details = await Promise.all(group.invoices.map(async invoice => {
                const response = await fetch(`${API_URL}/api/sales-invoices/${invoice.id}`, {
                    headers: authHeaders()
                });
                const data = await response.json();
                if (!response.ok || !data.success) {
                    throw new Error(data.message || `Failed to load invoice ${invoice.invoice_number}.`);
                }
                return data.invoice as InvoiceDetails;
            }));
            setPrintInvoices(details);
        } catch (error) {
            alert(error instanceof Error ? error.message : "Failed to load customer invoice details.");
        } finally {
            setPrintingCustomerKey(null);
        }
    };

    return (
        <div className="form-container" style={{ maxWidth: "1200px", margin: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h2 className="form-title">To Ship</h2>
                <button type="button" className="btn-secondary" onClick={loadInvoices} disabled={loading}>Refresh</button>
            </div>
            {loading ? <p>Loading invoices...</p> : invoices.length === 0 ? (
                <p style={{ padding: "20px", textAlign: "center", color: "#64748b" }}>No posted invoices are waiting to ship.</p>
            ) : (
                customerGroups.map(group => (
                    <section key={group.key} style={{ marginBottom: "28px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "18px 0 10px" }}>
                            <h3 style={{ margin: 0 }}>{group.customerName} <span style={{ color: "#64748b", fontSize: "14px", fontWeight: 400 }}>({group.invoices.length} invoice{group.invoices.length === 1 ? "" : "s"})</span></h3>
                            <button
                                type="button"
                                className="btn-primary"
                                onClick={() => printCustomerInvoices(group)}
                                disabled={printingCustomerKey === group.key}
                            >
                                {printingCustomerKey === group.key ? "Preparing..." : "Print Warehouse Pickup"}
                            </button>
                        </div>
                        <div className="table-responsive" style={{ overflowX: "auto" }}>
                            <table className="custom-table" style={{ minWidth: "850px" }}>
                                <thead>
                                    <tr>
                                        <th>Invoice #</th>
                                        <th>Date</th>
                                        <th style={{ textAlign: "right" }}>Total</th>
                                        <th>Shipping Method</th>
                                        <th>Remarks (optional)</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {group.invoices.map(invoice => (
                                        <tr key={invoice.id}>
                                            <td>{invoice.invoice_number}</td>
                                            <td>{new Date(invoice.date).toLocaleDateString()}</td>
                                            <td style={{ textAlign: "right" }}>{Number(invoice.grand_total).toFixed(2)}</td>
                                            <td>
                                                <select
                                                    className="form-input"
                                                    value={invoice.shipping_method || ""}
                                                    onChange={event => setInvoices(current => current.map(item => item.id === invoice.id ? { ...item, shipping_method: event.target.value } : item))}
                                                >
                                                    <option value="">Select method</option>
                                                    <option value="Company Delivery">Company Delivery</option>
                                                    <option value="Courier">Courier</option>
                                                    <option value="Other">Other</option>
                                                </select>
                                            </td>
                                            <td>
                                                <input
                                                    className="form-input"
                                                    value={invoice.shipping_remarks || ""}
                                                    onChange={event => setInvoices(current => current.map(item => item.id === invoice.id ? { ...item, shipping_remarks: event.target.value } : item))}
                                                    placeholder="Optional remarks"
                                                />
                                            </td>
                                            <td>
                                                <button type="button" className="btn-primary" onClick={() => updateInvoice(invoice)} disabled={savingId === invoice.id}>
                                                    {savingId === invoice.id ? "Saving..." : "Mark Shipped"}
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>
                ))
            )}
            {printInvoices.length > 0 && (
                <div
                    className="to-ship-print-area"
                    style={{ zoom: Math.min(1, 24 / Math.max(24, warehouseItems.length)) }}
                >
                    <header className="warehouse-pick-list-header">
                        <div>
                            <h1>Warehouse Pick List</h1>
                            <p><strong>Customer:</strong> {printInvoices[0].customer_name || "Unknown customer"}</p>
                            <p><strong>Invoices:</strong> {printInvoices.map(invoice => invoice.invoice_number).join(", ")}</p>
                        </div>
                        <div className="warehouse-pick-list-meta">
                            <p><strong>Prepared:</strong> {new Date().toLocaleDateString()}</p>
                            <p><strong>Unique items:</strong> {warehouseItems.length}</p>
                        </div>
                    </header>
                    <table className="warehouse-pick-list-table">
                        <thead>
                            <tr>
                                <th>Picked</th>
                                <th>Item Code</th>
                                <th>Item Description</th>
                                <th>Total Qty</th>
                                <th>Invoice(s)</th>
                            </tr>
                        </thead>
                        <tbody>
                            {warehouseItems.map(item => (
                                <tr key={item.item_code}>
                                    <td><span className="warehouse-pick-checkbox" /></td>
                                    <td><strong>{item.item_code}</strong></td>
                                    <td>{item.item_name}</td>
                                    <td className="warehouse-pick-list-quantity">{item.quantity}</td>
                                    <td>{item.invoice_numbers.join(", ")}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <style>{`
                .to-ship-print-area { display: none; }
                @media print {
                    body * { visibility: hidden !important; }
                    .to-ship-print-area, .to-ship-print-area * { visibility: visible !important; }
                    .to-ship-print-area {
                        display: block !important;
                        position: absolute;
                        inset: 0;
                        width: 100%;
                        height: 210mm;
                        padding: 8mm;
                        color: #111;
                        background: #fff;
                        font-size: 10px;
                    }
                    .warehouse-pick-list-header {
                        display: flex;
                        justify-content: space-between;
                        border-bottom: 2px solid #222;
                        padding-bottom: 8px;
                        margin-bottom: 10px;
                    }
                    .warehouse-pick-list-header h1 { font-size: 18px; margin: 0 0 6px; }
                    .warehouse-pick-list-header p { margin: 3px 0; }
                    .warehouse-pick-list-meta { text-align: right; }
                    .warehouse-pick-list-table { width: 100%; border-collapse: collapse; }
                    .warehouse-pick-list-table th,
                    .warehouse-pick-list-table td { border: 1px solid #999; padding: 4px 6px; text-align: left; }
                    .warehouse-pick-list-table th { background: #eee; }
                    .warehouse-pick-list-quantity { text-align: right !important; font-weight: bold; }
                    .warehouse-pick-checkbox { display: inline-block; width: 12px; height: 12px; border: 1px solid #222; }
                    @page { size: A4 landscape; margin: 0; }
                }
            `}</style>
        </div>
    );
}