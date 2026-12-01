import { API_URL } from "../../api";
import { useEffect, useState } from "react";
import { authHeaders, getSessionUser, hasAccess } from "../../access";

export default function ItemInquiry() {
    const [searchTerm, setSearchTerm] = useState("");
    const [searchResults, setSearchResults] = useState<any[]>([]);
    const [brands, setBrands] = useState<any[]>([]);
    const [brandFilter, setBrandFilter] = useState("");
    const [searchError, setSearchError] = useState("");
    const [brandError, setBrandError] = useState("");
    const [searchLoading, setSearchLoading] = useState(false);
    const [loading, setLoading] = useState(false);
    const [report, setReport] = useState<any>(null);
    const hasCostAccess = hasAccess(getSessionUser(), "cost_price_access");

    useEffect(() => {
        let cancelled = false;
        fetch(`${API_URL}/api/brands`, { headers: authHeaders() })
            .then(async response => {
                if (!response.ok) throw new Error("Unable to load brands.");
                return response.json();
            })
            .then(data => {
                if (!cancelled) setBrands(Array.isArray(data) ? data : []);
            })
            .catch(error => {
                if (!cancelled) setBrandError(error.message);
            });
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        let cancelled = false;
        const timeout = window.setTimeout(async () => {
            if (!searchTerm.trim() && !brandFilter) {
                setSearchResults([]);
                setSearchError("");
                setSearchLoading(false);
                return;
            }

            setSearchLoading(true);
            setSearchError("");
            try {
                const params = new URLSearchParams({ q: searchTerm.trim() });
                if (brandFilter) params.set("brandId", brandFilter);
                const response = await fetch(`${API_URL}/api/newItem/search?${params}`, {
                    headers: authHeaders()
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.message || data.error || "Unable to search items.");
                if (!cancelled) setSearchResults(Array.isArray(data.items) ? data.items : []);
            } catch (error: any) {
                if (!cancelled) {
                    setSearchResults([]);
                    setSearchError(error.message || "Unable to search items.");
                }
            } finally {
                if (!cancelled) setSearchLoading(false);
            }
        }, 250);
        return () => {
            cancelled = true;
            window.clearTimeout(timeout);
        };
    }, [searchTerm, brandFilter]);

    const loadReport = async (itemCode: string) => {
        setLoading(true);
        try {
            const res = await fetch(`${API_URL}/api/newItem/report/${itemCode}`, {
                headers: authHeaders()
            });
            const data = await res.json();
            if (data.success) {
                setReport(data);
                setSearchTerm(`${data.item.Item_Code} - ${data.item.Description}`);
            } else {
                alert(data.error || "Failed to load report");
            }
        } catch {
            alert("Error loading report");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="form-container" style={{ maxWidth: '1000px', margin: 'auto' }}>
            <h2 className="form-title">Item Inquiry</h2>

            <div className="form-grid">
                <div className="form-group">
                    <label>Search by Item Name, Internal Code, or OEM Part Number</label>
                    <input
                        type="text"
                        className="form-input"
                        value={searchTerm}
                        onChange={(event) => setSearchTerm(event.target.value)}
                        placeholder="Search products and linked part numbers..."
                    />
                </div>
                <div className="form-group">
                    <label>Brand / OEM Filter</label>
                    <select className="form-input" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}>
                        <option value="">All brands</option>
                        {brands.map((brand: any) => (
                            <option key={brand.id} value={String(brand.id)}>
                                {brand.brand_name || brand.brand_code}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {searchLoading && <p>Searching items...</p>}
            {searchError && <p role="alert" style={{ color: "#b91c1c" }}>{searchError}</p>}
            {brandError && <p role="alert" style={{ color: "#b91c1c" }}>{brandError}</p>}
            {(searchTerm.trim() || brandFilter) && (
                <div className="table-responsive" style={{ overflowX: "auto", marginBottom: "2rem" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", minWidth: "900px" }}>
                        <thead>
                            <tr style={{ backgroundColor: "#f1f5f9" }}>
                                <th style={{ padding: "10px" }}>Item Code</th>
                                <th style={{ padding: "10px" }}>Product Name</th>
                                <th style={{ padding: "10px" }}>Brand / Part Number</th>
                                <th style={{ padding: "10px", textAlign: "right" }}>Stock</th>
                                <th style={{ padding: "10px", textAlign: "right" }}>Selling Price</th>
                                {hasCostAccess && <th style={{ padding: "10px", textAlign: "right" }}>Cost Price</th>}
                                <th style={{ padding: "10px" }}>Warehouse</th>
                            </tr>
                        </thead>
                        <tbody>
                            {searchResults.map((item: any) => (
                                <tr
                                    key={item.Item_Code}
                                    onClick={() => loadReport(item.Item_Code)}
                                    style={{ borderBottom: "1px solid #e2e8f0", cursor: "pointer" }}
                                >
                                    <td style={{ padding: "10px" }}>{item.Item_Code}</td>
                                    <td style={{ padding: "10px" }}>{item.Description}</td>
                                    <td style={{ padding: "10px" }}>
                                        {Array.isArray(item.oemMappings) && item.oemMappings.length
                                            ? item.oemMappings.map((mapping: any) => `${mapping.brandName} / ${mapping.partNumber}`).join(", ")
                                            : item.legacy_brand_name || "—"}
                                    </td>
                                    <td style={{ padding: "10px", textAlign: "right" }}>{item.stock_quantity}</td>
                                    <td style={{ padding: "10px", textAlign: "right" }}>{Number(item.sale_price || 0).toFixed(2)}</td>
                                    {hasCostAccess && (
                                        <td style={{ padding: "10px", textAlign: "right" }}>{Number(item.Cost || 0).toFixed(2)}</td>
                                    )}
                                    <td style={{ padding: "10px" }}>{item.warehouse_name || "Main Warehouse"}</td>
                                </tr>
                            ))}
                            {!searchLoading && searchResults.length === 0 && (
                                <tr>
                                    <td colSpan={hasCostAccess ? 7 : 6} style={{ padding: "14px", textAlign: "center" }}>
                                        No matching items found.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {loading && <p>Loading report...</p>}

            {report && !loading && (
                <div className="inquiry-report" style={{ marginTop: '2rem' }}>

                    <div className="summary-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '15px', marginBottom: '2rem' }}>
                        <div className="stat-card" style={{ padding: '15px', backgroundColor: '#f8fafc', borderRadius: '8px', borderLeft: '4px solid #3b82f6' }}>
                            <h4 style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>Current Stock</h4>
                            <h2 style={{ margin: '5px 0 0', color: '#1e293b' }}>{report.item.stock_quantity}</h2>
                        </div>
                        <div className="stat-card" style={{ padding: '15px', backgroundColor: '#f8fafc', borderRadius: '8px', borderLeft: '4px solid #22c55e' }}>
                            <h4 style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>Total Sold (Qty)</h4>
                            <h2 style={{ margin: '5px 0 0', color: '#1e293b' }}>{report.summary.total_sold_qty}</h2>
                        </div>
                        <div className="stat-card" style={{ padding: '15px', backgroundColor: '#f8fafc', borderRadius: '8px', borderLeft: '4px solid #eab308' }}>
                            <h4 style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>Total Purchased</h4>
                            <h2 style={{ margin: '5px 0 0', color: '#1e293b' }}>{report.summary.total_purchased_qty}</h2>
                        </div>
                        <div className="stat-card" style={{ padding: '15px', backgroundColor: '#f8fafc', borderRadius: '8px', borderLeft: '4px solid #ef4444' }}>
                            <h4 style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>Total Sales Returns</h4>
                            <h2 style={{ margin: '5px 0 0', color: '#1e293b' }}>{report.summary.total_sales_return_qty}</h2>
                        </div>
                        <div className="stat-card" style={{ padding: '15px', backgroundColor: '#fdf2f8', borderRadius: '8px', borderLeft: '4px solid #db2777' }}>
                            <h4 style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>Pending Draft Invoices</h4>
                            <h2 style={{ margin: '5px 0 0', color: '#1e293b' }}>{report.summary.total_draft_qty}</h2>
                        </div>
                        <div className="stat-card" style={{ padding: '15px', backgroundColor: '#f0fdf4', borderRadius: '8px', borderLeft: '4px solid #10b981' }}>
                            <h4 style={{ margin: 0, color: '#10b981', fontSize: '13px', fontWeight: 'bold' }}>Available to Sell</h4>
                            <h2 style={{ margin: '5px 0 0', color: '#047857' }}>
                                {(Number(report.item.stock_quantity) || 0) - (Number(report.summary.total_reserved_qty) || 0) - (Number(report.summary.total_draft_qty) || 0)}
                            </h2>
                        </div>
                    </div>

                    <h3 style={{ borderBottom: '2px solid #e2e8f0', paddingBottom: '10px', marginBottom: '15px' }}>Purchase Invoices</h3>
                    <div className="table-responsive" style={{ overflowX: 'auto', marginBottom: '30px' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                            <thead>
                                <tr style={{ backgroundColor: '#f1f5f9', borderBottom: '2px solid #cbd5e1' }}>
                                    <th style={{ padding: '12px' }}>Date</th>
                                    <th style={{ padding: '12px' }}>Invoice Number</th>
                                    <th style={{ padding: '12px' }}>Supplier Name</th>
                                    {hasCostAccess && <th style={{ padding: '12px', textAlign: 'right' }}>Unit Cost</th>}
                                    <th style={{ padding: '12px', textAlign: 'right' }}>QTY</th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.history && report.history.filter((m: any) => m.movement_type === 'purchase').length > 0 ? (
                                    report.history.filter((m: any) => m.movement_type === 'purchase').map((mov: any, idx: number) => (
                                        <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                            <td style={{ padding: '12px' }}>{new Date(mov.movement_date).toLocaleString()}</td>
                                            <td style={{ padding: '12px' }}>{mov.reference_id || '-'}</td>
                                            <td style={{ padding: '12px' }}>{mov.entity_name || '-'}</td>
                                            {hasCostAccess && (
                                                <td style={{ padding: '12px', textAlign: 'right' }}>
                                                    {mov.price ? Number(mov.price).toFixed(2) : '0.00'}
                                                </td>
                                            )}
                                            <td style={{ padding: '12px', textAlign: 'right', fontWeight: 'bold', color: '#16a34a' }}>
                                                {mov.quantity_change}
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={hasCostAccess ? 5 : 4} style={{ padding: '12px', textAlign: 'center', color: '#94a3b8' }}>No purchase invoices recorded for this item.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    <h3 style={{ borderBottom: '2px solid #e2e8f0', paddingBottom: '10px', marginBottom: '15px' }}>Sales Invoices</h3>
                    <div className="table-responsive" style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                            <thead>
                                <tr style={{ backgroundColor: '#f1f5f9', borderBottom: '2px solid #cbd5e1' }}>
                                    <th style={{ padding: '12px' }}>Date</th>
                                    <th style={{ padding: '12px' }}>Invoice Number</th>
                                    <th style={{ padding: '12px' }}>Customer Name</th>
                                    <th style={{ padding: '12px', textAlign: 'right' }}>Sale Price</th>
                                    <th style={{ padding: '12px', textAlign: 'right' }}>QTY</th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.history && report.history.filter((m: any) => m.movement_type === 'sales').length > 0 ? (
                                    report.history.filter((m: any) => m.movement_type === 'sales').map((mov: any, idx: number) => (
                                        <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                            <td style={{ padding: '12px' }}>{new Date(mov.movement_date).toLocaleString()}</td>
                                            <td style={{ padding: '12px' }}>{mov.reference_id || '-'}</td>
                                            <td style={{ padding: '12px' }}>{mov.entity_name || '-'}</td>
                                            <td style={{ padding: '12px', textAlign: 'right' }}>
                                                {mov.price ? Number(mov.price).toFixed(2) : '0.00'}
                                            </td>
                                            <td style={{ padding: '12px', textAlign: 'right', fontWeight: 'bold' }}>
                                                {mov.quantity_change}
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={5} style={{ padding: '12px', textAlign: 'center', color: '#94a3b8' }}>No sales invoices recorded for this item.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
