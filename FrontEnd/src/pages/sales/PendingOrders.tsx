import { API_URL } from "../../api";
import { useState, useEffect } from "react";
import { authHeaders } from "../../access";

export default function PendingOrders({ setPage }: any) {
    const [orders, setOrders] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [acceptingOrderId, setAcceptingOrderId] = useState<number | null>(null);
    const [canPostInvoices] = useState(() => {
        try {
            const user = JSON.parse(localStorage.getItem("erp_user") || "null");
            return !!user?.invoice_post_access
                || (Array.isArray(user?.privileges) && user.privileges.includes("draft-invoices"));
        } catch {
            return false;
        }
    });

    useEffect(() => {
        const fetchOrders = async () => {
            try {
                const res = await fetch(`${API_URL}/api/sales-orders/pending`, {
                    headers: authHeaders()
                });
                const data = await res.json();
                if (data.success) {
                    setOrders(data.orders);
                }
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchOrders();
    }, []);

    const handleAcceptOrder = async (order: any) => {
        if (!window.confirm(`Accept order ${order.order_number} and create an invoice ready to ship?`)) return;

        setAcceptingOrderId(order.id);
        try {
            const orderResponse = await fetch(`${API_URL}/api/sales-orders/${order.id}`, {
                headers: authHeaders()
            });
            const orderData = await orderResponse.json();
            if (!orderResponse.ok || !orderData.success) {
                throw new Error(orderData.message || "Failed to load order details.");
            }

            const items = (Array.isArray(orderData.items) ? orderData.items : [])
                .map((item: any) => {
                    const quantity = Number(item.ordered_quantity) - Number(item.invoiced_quantity || 0);
                    const unitPrice = Number(item.unit_price) || 0;
                    const discount = Number(item.discount) || 0;
                    return {
                        orderItemId: item.id,
                        itemCode: item.item_code,
                        quantity,
                        unitPrice,
                        discount,
                        lineTotal: (unitPrice - discount) * quantity
                    };
                })
                .filter((item: any) => item.quantity > 0);

            if (items.length === 0) {
                throw new Error("This order has no remaining items to invoice.");
            }

            const subtotal = items.reduce((sum: number, item: any) => sum + item.unitPrice * item.quantity, 0);
            const discountTotal = items.reduce((sum: number, item: any) => sum + item.discount * item.quantity, 0);
            const invoiceResponse = await fetch(`${API_URL}/api/sales-invoices`, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...authHeaders() },
                body: JSON.stringify({
                    customerId: orderData.order.customer_id,
                    orderId: orderData.order.id,
                    subtotal,
                    discountTotal,
                    grandTotal: subtotal - discountTotal,
                    amountPaid: 0,
                    paymentMethod: "Cash",
                    shippingStatus: "TO_SHIP",
                    status: "POSTED",
                    items
                })
            });
            const invoiceData = await invoiceResponse.json();
            if (!invoiceResponse.ok || !invoiceData.success) {
                throw new Error(invoiceData.message || "Failed to accept order.");
            }

            setOrders(current => current.filter(item => item.id !== order.id));
            alert(`Order accepted. Invoice ${invoiceData.invoiceNumber} is now in To Ship.`);
        } catch (error) {
            alert(error instanceof Error ? error.message : "Network error accepting order.");
        } finally {
            setAcceptingOrderId(null);
        }
    };

    const handleCancelOrder = async (orderId: number) => {
        if (!window.confirm("Are you sure you want to completely cancel this order and release all requested stock?")) return;

        try {
            const res = await fetch(`${API_URL}/api/sales-orders/${orderId}/cancel`, {
                method: "POST",
                headers: authHeaders()
            });
            const data = await res.json();
            if (data.success) {
                alert("Order successfully cancelled and stock released.");
                setOrders(orders.filter(o => o.id !== orderId));
            } else {
                alert(data.message || "Failed to cancel");
            }
        } catch (err) {
            alert("Network Error");
        }
    };

    return (
        <div className="form-container" style={{ maxWidth: '1200px', margin: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="form-title">Pending Sales Orders</h2>
                {!canPostInvoices && (
                    <button type="button" className="btn-secondary" onClick={() => setPage("sales-order")}>
                        + New Sales Order
                    </button>
                )}
            </div>

            {loading ? <p>Loading pending orders...</p> : (
                <div className="table-responsive" style={{ overflowX: 'auto', marginTop: '20px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                            <tr style={{ backgroundColor: '#f1f5f9', borderBottom: '2px solid #cbd5e1' }}>
                                <th style={{ padding: '12px', textAlign: 'left' }}>Order No</th>
                                <th style={{ padding: '12px', textAlign: 'left' }}>Date</th>
                                <th style={{ padding: '12px', textAlign: 'left' }}>Customer</th>
                                <th style={{ padding: '12px', textAlign: 'left' }}>PO Num</th>
                                <th style={{ padding: '12px', textAlign: 'right' }}>Grand Total</th>
                                <th style={{ padding: '12px', textAlign: 'center' }}>Status</th>
                                {canPostInvoices && <th style={{ padding: '12px', textAlign: 'center' }}>Actions</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {orders.length === 0 && (
                                <tr>
                                    <td colSpan={canPostInvoices ? 7 : 6} style={{ textAlign: 'center', padding: '15px' }}>No pending orders found.</td>
                                </tr>
                            )}
                            {orders.map(order => (
                                <tr key={order.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                    <td style={{ padding: '12px' }}><strong>{order.order_number}</strong></td>
                                    <td style={{ padding: '12px' }}>{new Date(order.order_date).toLocaleDateString()}</td>
                                    <td style={{ padding: '12px' }}>{order.customer_code} - {order.customer_name}</td>
                                    <td style={{ padding: '12px' }}>{order.po_number || '-'}</td>
                                    <td style={{ padding: '12px', textAlign: 'right' }}>{parseFloat(order.grand_total).toFixed(2)}</td>
                                    <td style={{ padding: '12px', textAlign: 'center' }}>
                                        <span style={{ backgroundColor: order.status === 'PENDING' ? '#fef08a' : '#bfdbfe', padding: '4px 8px', borderRadius: '4px', fontSize: '12px' }}>
                                            {order.status}
                                        </span>
                                    </td>
                                    {canPostInvoices && (
                                        <td style={{ padding: '12px', textAlign: 'center', display: 'flex', gap: '10px', justifyContent: 'center' }}>
                                            <button className="btn-primary" style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => handleAcceptOrder(order)} disabled={acceptingOrderId === order.id}>
                                                {acceptingOrderId === order.id ? "Accepting..." : "Accept Order"}
                                            </button>
                                            <button className="btn-secondary" style={{ padding: '6px 12px', fontSize: '12px', backgroundColor: '#fee2e2', color: '#ef4444', borderColor: '#fca5a5' }} onClick={() => handleCancelOrder(order.id)}>
                                                Cancel
                                            </button>
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
