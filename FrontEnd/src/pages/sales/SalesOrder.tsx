import { API_URL } from "../../api";
import { useState, useEffect } from "react";
import { authHeaders } from "../../access";
import "./SalesOrder.css";

export default function SalesOrder({ setPage }: any) {
    const [customerSearch, setCustomerSearch] = useState("");
    const [customerResults, setCustomerResults] = useState<any[]>([]);
    const [showCustDropdown, setShowCustDropdown] = useState(false);

    const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
    const [poNumber, setPoNumber] = useState("");
    const [note, setNote] = useState("");

    const [itemSearch, setItemSearch] = useState("");
    const [itemResults, setItemResults] = useState<any[]>([]);
    const [showItemDropdown, setShowItemDropdown] = useState(false);

    const [orderItems, setOrderItems] = useState<any[]>([]);
    const [isSaving, setIsSaving] = useState(false);

    const [discountTier, setDiscountTier] = useState<"discount1" | "discount2" | "discount3">("discount1");

    // Apply the correct discount tier if customer changes secretly
    useEffect(() => {
        if (orderItems.length > 0) {
            const updated = orderItems.map(item => {
                const discAmt = parseFloat(item[discountTier] || item.discount) || 0;
                return {
                    ...item,
                    discount: discAmt,
                    lineTotal: (parseFloat(item.unitPrice) - discAmt) * parseFloat(item.quantity)
                };
            });
            // We use simple comparison to prevent infinite loops when arrays change
            const diff = updated.some((u, i) => u.discount !== orderItems[i].discount || u.lineTotal !== orderItems[i].lineTotal);
            if (diff) {
                setOrderItems(updated);
            }
        }
    }, [discountTier, orderItems]);

    // Calculate totals
    const subtotal = orderItems.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);
    const totalDiscount = orderItems.reduce((sum, item) => sum + (item.discount * item.quantity), 0);
    const grandTotal = subtotal - totalDiscount;

    const handleCustomerSearch = async (e: any) => {
        const val = e.target.value.toUpperCase();
        setCustomerSearch(val);
        setShowCustDropdown(true);

        try {
            const query = new URLSearchParams({ q: val });
            const res = await fetch(`${API_URL}/api/customers/search?${query}`, {
                headers: authHeaders()
            });
            const data = await res.json();
            setCustomerResults(Array.isArray(data) ? data : []);
        } catch (e) { }
    };

    const handleSelectCustomer = (c: any) => {
        setSelectedCustomer(c);
        setCustomerSearch(`${c.customer_code} - ${c.customer_name}`);
        setShowCustDropdown(false);

        // Auto-select discount tier based on customer mapping
        const tier = String(c.discount_tier || "").toLowerCase();
        if (tier.includes("2")) setDiscountTier("discount2");
        else if (tier.includes("3")) setDiscountTier("discount3");
        else setDiscountTier("discount1");
    };

    const handleItemSearch = async (e: any) => {
        const val = e.target.value.toUpperCase();
        setItemSearch(val);

        if (val.length > 0) {
            setShowItemDropdown(true);
            try {
                const query = new URLSearchParams({ q: val });
                const res = await fetch(`${API_URL}/api/newItem/search?${query}`, {
                    headers: authHeaders()
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.message || "Item search failed.");

                // Fetch strictly available stock for each
                const results = Array.isArray(data.items) ? data.items : [];
                const enriched = await Promise.all(results.map(async (itm: any) => {
                    const stRes = await fetch(`${API_URL}/api/sales-orders/stock/${encodeURIComponent(itm.Item_Code)}`, {
                        headers: authHeaders()
                    });
                    const stData = await stRes.json();
                    return { ...itm, availableStock: stData.available || 0 };
                }));
                setItemResults(enriched);
            } catch (error) {
                console.error("Item search failed:", error instanceof Error ? error.message : "UNKNOWN");
                setItemResults([]);
            }
        } else {
            setShowItemDropdown(false);
        }
    };

    const addOrderItem = (item: any) => {
        if (orderItems.find(i => i.itemCode === item.Item_Code)) {
            alert("Item already added to the order.");
            return;
        }
        setOrderItems([...orderItems, {
            itemCode: item.Item_Code,
            productId: item.Product_ID,
            description: item.Description,
            unitPrice: parseFloat(item.sale_price) || 0,
            quantity: 1,
            discount1: parseFloat(item["1st_discount"]) || 0,
            discount2: parseFloat(item["2st_discount"]) || 0,
            discount3: parseFloat(item["3st_discount"]) || 0,
            discount: parseFloat(item[discountTier]) || 0,
            availableStock: item.availableStock,
            lineTotal: (parseFloat(item.sale_price) - (parseFloat(item[discountTier]) || 0)) * 1
        }]);
        setItemSearch("");
        setShowItemDropdown(false);
    };

    const updateItemQty = (index: number, newQty: string) => {
        const updated = [...orderItems];
        const item = updated[index];
        if (newQty !== "" && Number(newQty) > item.availableStock) {
            alert(`Insufficient active stock! Only ${item.availableStock} available to reserve.`);
            newQty = String(item.availableStock);
        }
        item.quantity = newQty;
        item.lineTotal = (item.unitPrice - item.discount) * (Number(newQty) || 0);
        setOrderItems(updated);
    };

    const removeItem = (index: number) => {
        const updated = [...orderItems];
        updated.splice(index, 1);
        setOrderItems(updated);
    };

    const saveOrder = async () => {
        if (!selectedCustomer) return alert("Select a customer first");
        if (orderItems.length === 0) return alert("Add at least one item");
        if (orderItems.some(item => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0)) {
            return alert("Enter a quantity greater than zero for every order item.");
        }

        setIsSaving(true);
        const payload = {
            customerId: selectedCustomer.id,
            poNumber,
            note,
            subtotal,
            discountTotal: totalDiscount,
            grandTotal,
            items: orderItems.map(item => ({ ...item, quantity: Number(item.quantity) }))
        };

        try {
            const res = await fetch(`${API_URL}/api/sales-orders`, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...authHeaders() },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (data.success) {
                alert(`Order saved successfully! Order Number: ${data.orderNumber}`);
                if (setPage) setPage("pending-orders");
                else window.location.reload();
            } else {
                alert(data.message || "Failed to save order");
            }
        } catch (e: any) {
            alert("Network error saving order!");
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="form-container" style={{ maxWidth: '1200px', margin: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="form-title">Create Sales Order</h2>
                {setPage && (
                    <button type="button" className="btn-secondary" onClick={() => setPage("pending-orders")}>
                        View Pending Orders
                    </button>
                )}
            </div>

            {/* Header section (Customer & Docs) */}
            <div className="form-section">
                <h3 className="section-title">Order Info</h3>
                <div className="sales-order-customer">
                    <div className="form-group" style={{ position: 'relative', zIndex: 10 }}>
                        <label>Select Customer</label>
                        <input type="text" className="form-input" placeholder="Search by name or code..." value={customerSearch} onChange={handleCustomerSearch} onFocus={handleCustomerSearch} />
                        {showCustDropdown && customerResults.length > 0 && (
                            <div className="autocomplete-dropdown" style={{ top: '100%', position: 'absolute', width: '100%', zIndex: 1000 }}>
                                {customerResults.map(c => (
                                    <div key={c.id} className="autocomplete-item" onMouseDown={() => handleSelectCustomer(c)}>
                                        <strong>{c.customer_code}</strong> | {c.customer_name}
                                    </div>
                                ))}
                            </div>
                        )}
                        {selectedCustomer && (
                            <div style={{ marginTop: '10px', fontSize: '13px', backgroundColor: '#f8fafc', padding: '10px', borderRadius: '4px' }}>
                                <strong>{selectedCustomer.customer_name}</strong><br />
                                Phone: {selectedCustomer.contact_number} <br />
                                Address: {selectedCustomer.address} <br />
                                Tier: {selectedCustomer.discount_tier}
                                <div style={{ marginTop: '10px' }}>
                                    <label style={{ fontSize: '12px' }}>Apply Discount Tier:</label>
                                    <select
                                        className="form-input"
                                        style={{ padding: '4px', fontSize: '13px', marginLeft: '10px', width: 'auto' }}
                                        value={discountTier}
                                        onChange={(e: any) => {
                                            setDiscountTier(e.target.value);
                                            // Recalculate all lines
                                            const tier = e.target.value;
                                            const updated = orderItems.map(item => {
                                                item.get = function () { return item[tier] || 0; };
                                                item.discount = item[tier] || 0;
                                                item.lineTotal = (item.unitPrice - item.discount) * item.quantity;
                                                return item;
                                            });
                                            setOrderItems(updated);
                                        }}
                                    >
                                        <option value="discount1">Type 1</option>
                                        <option value="discount2">Type 2</option>
                                        <option value="discount3">Type 3</option>
                                    </select>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                <div className="sales-order-metadata">
                    <div className="form-group">
                        <label>PO Number (Cust Ref)</label>
                        <input type="text" className="form-input" value={poNumber} onChange={e => setPoNumber(e.target.value)} />
                    </div>
                    <div className="form-group">
                        <label>Internal Note</label>
                        <input type="text" className="form-input" value={note} onChange={e => setNote(e.target.value)} />
                    </div>
                </div>
            </div>

            {/* Product selection */}
            <div className="form-section" style={{ marginTop: '20px' }}>
                <h3 className="section-title">Add Items</h3>
                <div className="form-group sales-order-item-search" style={{ position: 'relative', zIndex: 5 }}>
                    <label htmlFor="sales-order-item-search">Search Item</label>
                    <input id="sales-order-item-search" type="text" className="form-input" placeholder="Search item code/ID/description..." value={itemSearch} onChange={handleItemSearch} />
                    {showItemDropdown && itemResults.length > 0 && (
                        <div className="autocomplete-dropdown" style={{ top: '100%', position: 'absolute', width: '100%', zIndex: 20 }}>
                            {itemResults.map(itm => (
                                <div key={itm.Item_Code} className="autocomplete-item" onMouseDown={() => addOrderItem(itm)}>
                                    <strong>{itm.Product_ID}</strong> - {itm.Description} <span style={{ color: itm.availableStock > 0 ? 'green' : 'red' }}>(Avail: {itm.availableStock})</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="sales-order-items-grid">
                    {orderItems.map((itm, idx) => (
                        <article key={itm.itemCode} className="sales-order-item-card">
                            <div className="sales-order-item-heading">
                                <div>
                                    <strong>{itm.description}</strong>
                                    <span>{itm.itemCode}</span>
                                </div>
                                <button
                                    type="button"
                                    className="sales-order-remove-item"
                                    onClick={() => removeItem(idx)}
                                    aria-label={`Remove ${itm.description} from order`}
                                >
                                    Remove
                                </button>
                            </div>
                            <div className="sales-order-item-info">
                                <span>Available stock <strong>{itm.availableStock}</strong></span>
                            </div>
                            <div className="sales-order-item-footer">
                                <label>
                                    Quantity
                                    <input
                                        type="number"
                                        min="1"
                                        max={itm.availableStock}
                                        value={itm.quantity}
                                        onChange={e => updateItemQty(idx, e.target.value)}
                                        className="form-input"
                                    />
                                </label>
                            </div>
                        </article>
                    ))}
                    {orderItems.length === 0 && (
                        <div className="sales-order-items-empty">Search for an item above to add it to this order.</div>
                    )}
                </div>

                {orderItems.length > 0 && (
                    <div className="sales-order-submit-row">
                        <button type="button" className="btn-primary" onClick={saveOrder} disabled={isSaving}>
                            {isSaving ? "Saving Order..." : "PLACE ORDER"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
