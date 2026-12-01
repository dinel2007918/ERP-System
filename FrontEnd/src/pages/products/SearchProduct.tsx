import { API_URL } from "../../api";
import { useEffect, useRef, useState } from "react";
import { authHeaders } from "../../access";

type SearchFilters = {
    description: string;
    itemCode: string;
    productId: string;
    partNumber: string;
    brandId: string;
};

const EMPTY_FILTERS: SearchFilters = {
    description: "",
    itemCode: "",
    productId: "",
    partNumber: "",
    brandId: ""
};

async function readJsonResponse(response: Response) {
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
        throw new Error("The item search API did not return JSON. Check that the backend server is running on port 5005.");
    }
    return response.json();
}

function formatPrice(value: number | string | null | undefined) {
    return Number(value || 0).toFixed(2);
}

function descriptionMatchPosition(description: string, searchTerm: string) {
    const escapedTerm = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return description.search(new RegExp(`(^|[^A-Z0-9])${escapedTerm}`, "i"));
}

export default function SearchProduct() {
    const [filters, setFilters] = useState<SearchFilters>({ ...EMPTY_FILTERS });
    const [brands, setBrands] = useState<any[]>([]);
    const [items, setItems] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");
    const [brandsError, setBrandsError] = useState("");
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const lastRefreshTrigger = useRef(0);

    useEffect(() => {
        let cancelled = false;
        fetch(`${API_URL}/api/brands`, { headers: authHeaders() })
            .then(async response => {
                const data = await readJsonResponse(response);
                if (!response.ok) throw new Error(data.message || "Unable to load brands.");
                return data;
            })
            .then(data => {
                if (!cancelled) setBrands(Array.isArray(data) ? data : []);
            })
            .catch(fetchError => {
                if (!cancelled) setBrandsError(fetchError.message || "Unable to load brands.");
            });
        return () => { cancelled = true; };
    }, []);

    const updateFilter = (key: keyof SearchFilters, value: string) => {
        setFilters(current => ({ ...current, [key]: value }));
        setItems([]);
        setIsLoading(false);
        setError("");
    };

    useEffect(() => {
        const hasFilters = Object.values(filters).some(value => value.trim().length > 0);
        if (!hasFilters) {
            return;
        }

        const controller = new AbortController();
        const refreshRequested = refreshTrigger !== lastRefreshTrigger.current;
        lastRefreshTrigger.current = refreshTrigger;
        const timeout = window.setTimeout(async () => {
            setIsLoading(true);
            setError("");

            const query = new URLSearchParams();
            if (filters.description.trim()) query.set("description", filters.description.trim());
            if (filters.itemCode.trim()) query.set("itemCode", filters.itemCode.trim());
            if (filters.productId.trim()) query.set("productId", filters.productId.trim());
            if (filters.partNumber.trim()) query.set("partNumber", filters.partNumber.trim());
            if (filters.brandId) query.set("brandId", filters.brandId);

            try {
                const response = await fetch(`${API_URL}/api/newItem/search?${query}`, {
                    headers: authHeaders(),
                    signal: controller.signal
                });
                const data = await readJsonResponse(response);
                if (!response.ok) throw new Error(data.message || data.error || "Unable to search products.");
                if (!controller.signal.aborted) {
                    let results = Array.isArray(data.items) ? data.items : [];
                    const descriptionTerm = filters.description.trim();
                    if (descriptionTerm) {
                        results = results
                            .map((item: any) => ({
                                item,
                                matchPosition: descriptionMatchPosition(String(item.Description || ""), descriptionTerm)
                            }))
                            .filter((result: any) => result.matchPosition >= 0)
                            .sort((a: any, b: any) =>
                                a.matchPosition - b.matchPosition
                                || String(a.item.Description || "").localeCompare(String(b.item.Description || ""))
                            )
                            .map((result: any) => result.item);
                    }
                    setItems(results);
                }
            } catch (searchError) {
                if (controller.signal.aborted) return;
                setError(searchError instanceof Error ? searchError.message : "Unable to search products.");
                setItems([]);
            } finally {
                if (!controller.signal.aborted) setIsLoading(false);
            }
        }, refreshRequested ? 0 : 300);

        return () => {
            window.clearTimeout(timeout);
            controller.abort();
        };
    }, [filters, refreshTrigger]);

    const refreshSearch = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setRefreshTrigger(current => current + 1);
    };

    const clearFilters = () => {
        setFilters({ ...EMPTY_FILTERS });
        setItems([]);
        setIsLoading(false);
        setError("");
    };

    return (
        <div className="form-container" style={{ maxWidth: 1500, margin: "auto" }}>
            <h2 className="form-title">Search Product</h2>
            <form onSubmit={refreshSearch}>
                <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", alignItems: "end" }}>
                    <div className="form-group">
                        <label>Technical Description</label>
                        <input
                            className="form-input"
                            value={filters.description}
                            onChange={event => updateFilter("description", event.target.value)}
                            placeholder="Technical Description"
                        />
                    </div>
                    <div className="form-group">
                        <label>Item Code / No</label>
                        <input
                            className="form-input"
                            value={filters.itemCode}
                            onChange={event => updateFilter("itemCode", event.target.value)}
                            placeholder="Item Code / No"
                        />
                    </div>
                    <div className="form-group">
                        <label>Product Id</label>
                        <input
                            className="form-input"
                            value={filters.productId}
                            onChange={event => updateFilter("productId", event.target.value)}
                            placeholder="Product Id"
                        />
                    </div>
                    <div className="form-group">
                        <label>Part No</label>
                        <input
                            className="form-input"
                            value={filters.partNumber}
                            onChange={event => updateFilter("partNumber", event.target.value)}
                            placeholder="Part No"
                        />
                    </div>
                    <div className="form-group">
                        <label>Brand</label>
                        <select
                            className="form-input"
                            value={filters.brandId}
                            onChange={event => updateFilter("brandId", event.target.value)}
                        >
                            <option value="">All Brands</option>
                            {brands.map(brand => (
                                <option key={brand.id} value={String(brand.id)}>
                                    {brand.brand_name || brand.brand_code}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="form-actions" style={{ margin: 0 }}>
                        <button className="btn-primary" type="submit" disabled={isLoading}>
                            {isLoading ? "Searching..." : "Refresh"}
                        </button>
                        <button className="btn-secondary" type="button" onClick={clearFilters}>
                            Clear
                        </button>
                    </div>
                </div>
            </form>

            {(brandsError || error) && (
                <p role="alert" style={{ color: "#b91c1c", margin: "12px 0" }}>{brandsError || error}</p>
            )}

            <div className="table-responsive" style={{ overflowX: "auto", marginTop: 20 }}>
                <table className="custom-table" style={{ minWidth: 1250 }}>
                    <thead>
                        <tr>
                            <th>*</th>
                            <th>Tech Description</th>
                            <th>Brand</th>
                            <th>Pro Id</th>
                            <th>Item Code</th>
                            <th>No</th>
                            <th>Part No</th>
                            <th style={{ textAlign: "right" }}>Price</th>
                            <th style={{ textAlign: "right" }}>Disc</th>
                            <th style={{ textAlign: "right" }}>D.Price</th>
                            <th>ID</th>
                            <th>OD</th>
                            <th>H</th>
                            <th>T</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item, index) => {
                            const discount = Number(item["1st_discount"] || 0);
                            const salePrice = Number(item.sale_price || 0);
                            const brandNames = [
                                item.legacy_brand_name,
                                ...(Array.isArray(item.oemMappings) ? item.oemMappings : [])
                                    .map((mapping: any) => mapping.brandName)
                            ]
                                .filter(Boolean)
                                .filter((name: string, nameIndex: number, names: string[]) =>
                                    names.findIndex(candidate => candidate.toLowerCase() === name.toLowerCase()) === nameIndex
                                );
                            return (
                                <tr key={item.Item_Code}>
                                    <td>{index + 1}</td>
                                    <td>{item.Description}</td>
                                    <td>{brandNames.join(", ") || "—"}</td>
                                    <td>{item.Product_ID}</td>
                                    <td>{item.Item_Code}</td>
                                    <td>{item.stock_quantity ?? "—"}</td>
                                    <td>{Array.isArray(item.oemMappings) && item.oemMappings.length
                                        ? item.oemMappings.map((mapping: any) => mapping.partNumber).filter(Boolean).join(", ")
                                        : "—"}</td>
                                    <td style={{ textAlign: "right" }}>{formatPrice(salePrice)}</td>
                                    <td style={{ textAlign: "right" }}>{formatPrice(discount)}</td>
                                    <td style={{ textAlign: "right" }}>{formatPrice(Math.max(salePrice - discount, 0))}</td>
                                    <td>{item.ID ?? "—"}</td>
                                    <td>{item.OD ?? "—"}</td>
                                    <td>{item.H ?? "—"}</td>
                                    <td>{item.T ?? "—"}</td>
                                </tr>
                            );
                        })}
                        {!isLoading && items.length === 0 && (
                            <tr>
                                <td colSpan={14} style={{ textAlign: "center", padding: 24 }}>
                                    {error ? "Unable to load matching products." : "Type in a filter to see matching products."}
                                </td>
                            </tr>
                        )}
                        {isLoading && (
                            <tr>
                                <td colSpan={14} style={{ textAlign: "center", padding: 24 }}>Searching products...</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
