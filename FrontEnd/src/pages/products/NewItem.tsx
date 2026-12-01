import { API_URL } from "../../api";
import { useEffect, useState } from "react";
import { authHeaders, getSessionUser, hasAccess } from "../../access";

type OemMappingDraft = {
    brandId: string;
    newBrandName: string;
    newBrandMode: boolean;
    partNumber: string;
};

const EMPTY_OEM_MAPPING: OemMappingDraft = { brandId: "", newBrandName: "", newBrandMode: false, partNumber: "" };

export default function AddItem() {
    //item details
    const [brandCode, setBrandCode] = useState("");
    const [brandSearchTerm, setBrandSearchTerm] = useState("");
    const [showBrandDropdown, setShowBrandDropdown] = useState(false);
    const [itemCode, setItemcode] = useState("");
    const [productId, setProductId] = useState("");
    const [isGenerating, setIsGenerating] = useState(false);
    const [discription, setDiscription] = useState("");
    //price details
    const [cost, setCost] = useState("");
    const [salePrice, setSalePrice] = useState("");
    const [discount1, setDiscount1] = useState("");
    const [discount2, setDiscount2] = useState("");
    const [discount3, setDiscount3] = useState("");
    const [initialStock, setInitialStock] = useState("0");
    const [oemMappings, setOemMappings] = useState<OemMappingDraft[]>([]);
    const [brands, setBrands] = useState<any[]>([]);

    const [recalledItemCode, setRecalledItemCode] = useState("");
    const [searchResults, setSearchResults] = useState([]);
    const [showSearchDropdown, setShowSearchDropdown] = useState(false);

    const [hasCostAccess] = useState(() => hasAccess(getSessionUser(), "cost_price_access"));
    const [canModifyDiscounts] = useState(() => hasAccess(getSessionUser(), "max_disc_modify"));
    const [brandsError, setBrandsError] = useState("");
    const [searchError, setSearchError] = useState("");
    const primaryBrandCode = brandCode;

    //load the excisting brands from the database
    useEffect(() => {
        fetch(`${API_URL}/api/brands`, { headers: authHeaders() })
            .then(async response => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.message || "Unable to load brands.");
                return data;
            })
            .then(data => {
                setBrands(Array.isArray(data) ? data : []);
                setBrandsError("");
            })
            .catch(error => {
                setBrands([]);
                setBrandsError(error instanceof Error ? error.message : "Unable to load brands.");
            });

    }, []);

    // Keep existing item codes stable while recalling; generate new codes from the primary brand.
    useEffect(() => {
        if (recalledItemCode) {
            return;
        }

        if (primaryBrandCode) {
            setIsGenerating(true);
            fetch(`${API_URL}/api/newItem/next-item-code`, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...authHeaders() },
                body: JSON.stringify({ brandCode: primaryBrandCode })
            })
                .then(async response => {
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.message || "Unable to generate item code.");
                    if (typeof data.itemCode !== "string" || !data.itemCode) {
                        throw new Error("The item code API returned an invalid response.");
                    }
                    setItemcode(data.itemCode);
                })
                .catch(error => {
                    setItemcode("");
                    alert(error instanceof Error ? error.message : "Failed to connect to generate Item Code.");
                })
                .finally(() => {
                    setIsGenerating(false);
                });
        } else {
            setItemcode("");
        }
    }, [primaryBrandCode, recalledItemCode]);

    const handleBrandSearch = (e: any) => {
        const value = e.target.value.toUpperCase();
        setBrandSearchTerm(value);
        setShowBrandDropdown(true);

        const match = brands.find((b: any) =>
            (b.brand_name || b.brand_code).toLowerCase() === value.toLowerCase()
            || b.brand_code.toLowerCase() === value.toLowerCase()
        );
        setBrandCode(match?.brand_code || "");
    };

    const handleSelectBrand = (brand: any) => {
        setBrandSearchTerm(brand.brand_name || brand.brand_code);
        setBrandCode(brand.brand_code);
        setShowBrandDropdown(false);
    };

    const updateOemMapping = (index: number, patch: Partial<OemMappingDraft>) => {
        setOemMappings(current => current.map((mapping, mappingIndex) =>
            mappingIndex === index ? { ...mapping, ...patch } : mapping
        ));
    };

    const addOemMapping = () => {
        setOemMappings(current => [...current, { ...EMPTY_OEM_MAPPING }]);
    };

    const removeOemMapping = (index: number) => {
        setOemMappings(current => current.filter((_, mappingIndex) => mappingIndex !== index));
    };

    const handleSearchInput = async (e: any) => {
        const val = e.target.value.toUpperCase();
        setProductId(val);

        if (val.length > 0) {
            setShowSearchDropdown(true);
            try {
                const query = new URLSearchParams({ q: val });
                const res = await fetch(`${API_URL}/api/newItem/search?${query}`, {
                    headers: authHeaders()
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.message || "Item search failed.");
                setSearchResults(Array.isArray(data.items) ? data.items : []);
                setSearchError("");
            } catch (error) {
                setSearchResults([]);
                setSearchError(error instanceof Error ? error.message : "Item search failed.");
            }
        } else {
            setShowSearchDropdown(false);
            setSearchResults([]);
            setSearchError("");
        }
    };

    const handleRecall = async (targetId?: string) => {
        const idToRecall = targetId || productId;
        setShowSearchDropdown(false);

        if (!idToRecall) {
            alert("Please enter a Product ID to recall.");
            return;
        }

        try {
            const response = await fetch(`${API_URL}/api/newItem/recall/${encodeURIComponent(idToRecall)}`, {
                headers: authHeaders()
            });
            const data = await response.json();

            if (!response.ok) {
                alert(data.message || "Item not found.");
                return;
            }

            const item = data.item;
            setBrandCode(item.brand || "");
            setBrandSearchTerm(item.legacy_brand_name || item.brand || "");
            const recalledMappings = (Array.isArray(item.oemMappings) ? item.oemMappings : []).map((mapping: any) => ({
                brandId: String(mapping.brandId),
                newBrandName: "",
                newBrandMode: false,
                partNumber: mapping.partNumber || ""
            }));
            setOemMappings(recalledMappings);
            setRecalledItemCode(item.Item_Code || ""); // Lock code generator
            setItemcode(item.Item_Code || "");
            setProductId(item.Product_ID || "");
            setDiscription(item.Description || "");
            setCost(item.Cost || "");
            setSalePrice(item.sale_price || "");
            setInitialStock(String(item.stock_quantity ?? 0));
            setDiscount1(item["1st_discount"] || "");
            setDiscount2(item["2st_discount"] || "");
            setDiscount3(item["3st_discount"] || "");

            alert("Item recalled successfully!");
        } catch (error) {
            console.error("Error recalling item:", error);
            alert("Failed to connect to the server for recall.");
        }
    };
    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();

        if (!brandCode) {
            alert("Please select a valid brand from the suggestions.");
            return;
        }
        if (oemMappings.some(mapping =>
            (!mapping.brandId && !(mapping.newBrandMode && mapping.newBrandName.trim()))
            || !mapping.partNumber.trim()
        )) {
            alert("Complete the brand and part number for each optional OEM mapping row.");
            return;
        }
        const item = {
            Brand: brandCode,
            itemCode,
            productId,
            discription,
            cost,
            salePrice,
            initialStock,
            discount1,
            discount2,
            discount3,
            updateExisting: Boolean(recalledItemCode),
            oemMappings: oemMappings.map(mapping => ({
                brandId: mapping.brandId || null,
                brandName: mapping.newBrandName,
                partNumber: mapping.partNumber
            }))
        };
        try {
            const response = await fetch(`${API_URL}/api/newItem`, {
                method: "post",
                headers: {
                    "Content-Type": "application/json",
                    ...authHeaders()
                },
                body: JSON.stringify(item)
            });

            const data = await response.json();

            if (response.status === 409) {
                // Concurrency error: Duplicate key
                alert(data.message);
                // Clear the item code to force regeneration if user triggers the effect again by reselecting, 
                // but actually, just setting it to empty will show that it failed. 
                // A safer way is to just let them click 'Save' again (we could auto-regenerate it, 
                // but telling the user exactly what's up is fine per plan).
                if (!recalledItemCode) setItemcode("");
                return;
            }

            if (!response.ok) {
                alert(data.message || "Failed to save item.");
                return;
            }

            alert(data.message || "Item saved successfully.");
        } catch (error) {
            console.error("Error saving item:", error);
            alert("Failed to save. Please make sure the backend server is running.");
            return;
        }

        // Clear all inputs by setting them to an empty string
        setBrandCode("");
        setBrandSearchTerm("");
        setOemMappings([]);
        setItemcode("");
        setProductId("");
        setRecalledItemCode("");
        setDiscription("");
        setCost("");
        setSalePrice("");
        setInitialStock("0");
        setDiscount1("");
        setDiscount2("");
        setDiscount3("");
    };

    const handleCancel = () => {
        // Clear all inputs by setting them to an empty string
        setBrandCode("");
        setBrandSearchTerm("");
        setOemMappings([]);
        setItemcode("");
        setProductId("");
        setRecalledItemCode("");
        setDiscription("");
        setCost("");
        setSalePrice("");
        setInitialStock("0");
        setDiscount1("");
        setDiscount2("");
        setDiscount3("");
    };

    return (
        <div className="form-container">
            <h2 className="form-title">New Item Form</h2>
            {brandsError && <p role="alert" style={{ color: "#b91c1c" }}>{brandsError}</p>}
            <form onSubmit={handleSubmit} className="premium-form">

                <div className="form-grid">
                    <div className="form-group">
                        <label>Brand</label>
                        <div className="autocomplete-container">
                            <input
                                type="text"
                                className="form-input"
                                value={brandSearchTerm}
                                onChange={handleBrandSearch}
                                onFocus={() => setShowBrandDropdown(true)}
                                onBlur={() => setTimeout(() => setShowBrandDropdown(false), 200)}
                                placeholder="Select brand"
                                required
                            />
                            {showBrandDropdown && (
                                <div className="autocomplete-dropdown">
                                    {brands
                                        .filter((brand: any) =>
                                            (brand.brand_name || brand.brand_code)
                                                .toLowerCase()
                                                .includes(brandSearchTerm.toLowerCase())
                                        )
                                        .map((brand: any) => (
                                            <div
                                                key={brand.id}
                                                className="autocomplete-item"
                                                onMouseDown={() => handleSelectBrand(brand)}
                                            >
                                                {brand.brand_name || brand.brand_code}
                                            </div>
                                        ))}
                                </div>
                            )}
                            {searchError && <p role="alert" style={{ color: "#b91c1c" }}>{searchError}</p>}
                        </div>
                    </div>

                    <div className="form-group">
                        <label>Item Code</label>
                        <input
                            type="text"
                            className="form-input"
                            placeholder={isGenerating ? "Generating..." : "Auto-generated Item Code"}
                            value={itemCode}
                            readOnly
                            style={{ backgroundColor: "#e2e8f0", cursor: "not-allowed" }}
                        />
                    </div>
                </div>

                <div className="form-group" style={{ position: 'relative', zIndex: 5 }}>
                    <label>Product ID (Search & Recall Item)</label>
                    <div style={{ display: "flex", gap: "10px" }}>
                        <div className="autocomplete-container" style={{ flex: 1, position: 'relative' }}>
                            <input
                                type="text"
                                className="form-input"
                                placeholder="Enter Product ID or Search Description..."
                                value={productId}
                                onChange={handleSearchInput}
                                onFocus={() => { if (productId) setShowSearchDropdown(true); }}
                                onBlur={() => setTimeout(() => setShowSearchDropdown(false), 200)}
                            />
                            {showSearchDropdown && searchResults.length > 0 && (
                                <div className="autocomplete-dropdown" style={{ top: '100%', position: 'absolute', width: '100%', zIndex: 20 }}>
                                    {searchResults.map((item: any) => (
                                        <div
                                            key={item.Item_Code}
                                            className="autocomplete-item"
                                            onMouseDown={() => handleRecall(item.Product_ID)}
                                        >
                                            <strong>{item.Product_ID}</strong> - {item.Description} (Stock: {item.stock_quantity})
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                        <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => handleRecall()}
                            style={{ padding: "0 15px", whiteSpace: "nowrap" }}
                        >
                            Recall
                        </button>
                    </div>
                </div>

                <div className="form-group">
                    <label>Description</label>
                    <input
                        type="text"
                        className="form-input"
                        placeholder="Description..."
                        value={discription}
                        onChange={(e) => setDiscription(e.target.value.toUpperCase())}
                        required
                    />
                </div>

                <div className="form-grid">
                    <div className="form-group">
                        <label>{recalledItemCode ? "Current Stock (not changed here)" : "Initial Stock Quantity"}</label>
                        <input
                            type="number"
                            min="0"
                            max="99999999.99"
                            step="any"
                            className="form-input"
                            placeholder="0"
                            value={initialStock}
                            onChange={(e) => setInitialStock(e.target.value)}
                            readOnly={Boolean(recalledItemCode)}
                            required
                        />
                    </div>
                    {hasCostAccess && (
                        <div className="form-group">
                            <label>Cost</label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                placeholder="0.00"
                                value={cost}
                                onChange={(e) => setCost(e.target.value)}
                                required
                            />
                        </div>
                    )}

                    <div className="form-group">
                        <label>Sale Price</label>
                        <input
                            type="number"
                            step="0.01"
                            className="form-input"
                            placeholder="0.00"
                            value={salePrice}
                            onChange={(e) => setSalePrice(e.target.value)}
                            required
                        />
                    </div>
                </div>

                <div className="discount-section">
                    <h3>Discounts</h3>
                    <div className="discount-grid">
                        <div className="form-group">
                            <label>1st Discount</label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                placeholder="0.00"
                                value={discount1}
                                onChange={(e) => setDiscount1(e.target.value)}
                                disabled={!canModifyDiscounts}
                            />
                        </div>

                        <div className="form-group">
                            <label>2nd Discount</label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                placeholder="0.00"
                                value={discount2}
                                onChange={(e) => setDiscount2(e.target.value)}
                                disabled={!canModifyDiscounts}
                            />
                        </div>

                        <div className="form-group">
                            <label>3rd Discount</label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                placeholder="0.00"
                                value={discount3}
                                onChange={(e) => setDiscount3(e.target.value)}
                                disabled={!canModifyDiscounts}
                            />
                        </div>
                    </div>
                </div>

                <section className="discount-section">
                    <h3>Optional OEM Brand / Part Numbers</h3>
                    <div className="table-responsive" style={{ overflowX: "auto" }}>
                        <table className="custom-table" style={{ minWidth: 520 }}>
                            <thead>
                                <tr style={{ backgroundColor: "#08b9d1", color: "#0f172a" }}>
                                    <th>OEM/Brand</th>
                                    <th>Part No</th>
                                </tr>
                            </thead>
                            <tbody>
                                {oemMappings.map((mapping, index) => (
                                    <tr key={index}>
                                        <td>
                                            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                                <select
                                                    className="form-input"
                                                    value={mapping.brandId || (mapping.newBrandMode ? "__new__" : "")}
                                                    onChange={(event) => {
                                                        const value = event.target.value;
                                                        updateOemMapping(index, {
                                                            brandId: value && value !== "__new__" ? value : "",
                                                            newBrandName: value === "__new__" ? mapping.newBrandName : "",
                                                            newBrandMode: value === "__new__"
                                                        });
                                                    }}
                                                >
                                                    <option value="">Select brand</option>
                                                    {brands.map((brandOption: any) => (
                                                        <option key={brandOption.id} value={String(brandOption.id)}>
                                                            {brandOption.brand_name || brandOption.brand_code}
                                                        </option>
                                                    ))}
                                                    <option value="__new__">Add a new brand</option>
                                                </select>
                                                {oemMappings.length > 1 && (
                                                    <button
                                                        type="button"
                                                        className="btn-secondary"
                                                        onClick={() => removeOemMapping(index)}
                                                    >
                                                        Remove
                                                    </button>
                                                )}
                                            </div>
                                            {mapping.newBrandMode && (
                                                <input
                                                    type="text"
                                                    className="form-input"
                                                    placeholder="New brand / OEM name"
                                                    value={mapping.newBrandName}
                                                    onChange={(event) => updateOemMapping(index, { newBrandName: event.target.value })}
                                                    required
                                                />
                                            )}
                                        </td>
                                        <td>
                                            <input
                                                type="text"
                                                className="form-input"
                                                placeholder="Part No"
                                                value={mapping.partNumber}
                                                onChange={(event) => updateOemMapping(index, { partNumber: event.target.value })}
                                                required
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <button type="button" className="btn-secondary" onClick={addOemMapping}>
                        + Add OEM Brand / Part No.
                    </button>
                </section>

                <div className="form-actions">
                    <button type="button" className="btn-secondary" onClick={handleCancel}>Cancel</button>
                    <button type="submit" className="btn-primary">Save Item</button>
                </div>
            </form>
        </div>
    );
}