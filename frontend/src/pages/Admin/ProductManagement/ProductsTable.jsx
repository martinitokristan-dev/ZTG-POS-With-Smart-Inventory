import React, { useState, useEffect } from 'react';
import IOSSelect from '../../../shared/components/IOSSelect';
import LoadingSpinner from '../../../shared/components/LoadingSpinner';
import useDisplayChineseNames from '../../../shared/hooks/useDisplayChineseNames';
import useSystemSettings from '../../../shared/hooks/useSystemSettings';
import { matchesStatusFilter } from '../../../shared/utils/skuHelpers';
import CopyableText from '../../../shared/components/CopyableText';
import FormattedProductName from '../../../shared/components/FormattedProductName';
import { formatPrice, hasPoPrice } from '../../../shared/utils/price';

export default function ProductsTable({
    products,
    loading,
    categories,
    search, setSearch,
    categoryId, setCategoryId,
    statusFilter, setStatusFilter,
    sortOption, setSortOption,
    DEFAULT_PLACEHOLDER_IMAGE,
    onView, onEdit, onDamage, onDelete, onRestock, onToggleStatus,
    successMessage, setSuccessMessage,
    pagination,
    permissions = {},
}) {
    const [openDropdownId, setOpenDropdownId] = useState(null);
    const showChineseNames = useDisplayChineseNames();
    const { track_warehouse_locations, enable_dual_pricing, price1_label, price2_label } = useSystemSettings();

    const canEdit = permissions.canEdit ?? true;
    const canDelete = permissions.canDelete ?? true;
    const hasRowActions = canEdit || canDelete;

    // Close dropdowns on click outside
    useEffect(() => {
        const closeAll = () => setOpenDropdownId(null);
        document.addEventListener('click', closeAll);
        return () => document.removeEventListener('click', closeAll);
    }, []);

    // Auto-clear success toast after 3s
    useEffect(() => {
        if (successMessage) {
            const timer = setTimeout(() => setSuccessMessage(''), 3000);
            return () => clearTimeout(timer);
        }
    }, [successMessage, setSuccessMessage]);

    const renderRow = (product, isVariantSubRow, isFirstInGroup, parentProduct = null, isBottomRow = false) => {
        // Stock level colors
        const alertLevel = product.alert_limit || 5;
        const isOutOfStock = product.stock === 0;
        const isLowStock = product.stock > 0 && product.stock <= alertLevel;

        let stockStatusText = 'Active';
        let statusBg = 'var(--badge-green-bg, #DCFCE7)';
        let statusText = 'var(--badge-green-text, #15803D)';
        let statusBorder = 'var(--badge-green-border, transparent)';
        let stockColor = 'var(--badge-green-text, #1F2937)';
        let stockBorder = 'var(--badge-green-border, transparent)';

        if (isOutOfStock) {
            stockStatusText = 'No Stock';
            statusBg = 'var(--badge-red-bg, #FEE2E2)';
            statusText = 'var(--badge-red-text, #B91C1C)';
            statusBorder = 'var(--badge-red-border, transparent)';
            stockColor = 'var(--badge-red-text, #EF4444)';
            stockBorder = 'var(--badge-red-border, transparent)';
        } else if (isLowStock) {
            stockStatusText = 'Low Stock';
            statusBg = 'var(--badge-amber-bg, #FEF3C7)';
            statusText = 'var(--badge-amber-text, #B45309)';
            statusBorder = 'var(--badge-amber-border, transparent)';
            stockColor = 'var(--badge-amber-text, #D97706)';
            stockBorder = 'var(--badge-amber-border, transparent)';
        }

        let stockBadgeBg = 'var(--badge-green-bg, #F0FDF4)';
        if (isOutOfStock) stockBadgeBg = 'var(--badge-red-bg, #FEF2F2)';
        else if (isLowStock) stockBadgeBg = 'var(--badge-amber-bg, #FEFCE8)';

        // Variant options label
        let varLabel = '';
        if (isVariantSubRow) {
            const options = product.variant_options || product.variantOptions;
            if (options && Array.isArray(options)) {
                varLabel = options.map(opt => opt.value).join(', ');
            }
        }

        // Parent categories
        const catName = product.category?.name || parentProduct?.category?.name || 'Unassigned';

        // Check if status is explicitly disabled
        let finalStatusText = product.status || stockStatusText;
        if (product.status === 'Disabled') {
            statusBg = 'var(--badge-red-bg, #FEE2E2)';
            statusText = 'var(--badge-red-text, #DC2626)';
            statusBorder = 'var(--badge-red-border, transparent)';
            finalStatusText = 'Disabled';
        }

        return (
            <tr 
                key={product.id} 
                className="table-row-item"
                style={isFirstInGroup ? { borderTop: '2px solid var(--border)' } : {}}
            >
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)', maxWidth: '220px' }}>
                    <div className="flex items-center gap-3">
                        <img
                            src={product.image || parentProduct?.image || DEFAULT_PLACEHOLDER_IMAGE}
                            alt={product.name}
                            className="w-10 h-10 rounded-lg object-cover flex-shrink-0"
                            style={{ backgroundColor: 'var(--bg-secondary, #F1F5F9)', border: '1px solid var(--border, #E2E8F0)' }}
                            onError={(e) => { e.target.src = DEFAULT_PLACEHOLDER_IMAGE; }}
                        />
                        <div className="flex flex-col" style={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}>
                            {isVariantSubRow ? (
                                <FormattedProductName
                                    name={product.name || parentProduct?.name || '—'}
                                    variantOption={varLabel}
                                    brand={product.brand || parentProduct?.brand}
                                    blockVariant={true}
                                    style={{ fontSize: '15px' }}
                                />
                            ) : (
                                <FormattedProductName
                                    name={product.name || '—'}
                                    brand={product.brand}
                                    blockVariant={false}
                                    style={{ fontSize: '15px' }}
                                />
                            )}
                            {showChineseNames && product.chinese_name && <span style={{ fontSize: '12px', color: 'var(--table-text-secondary)', fontWeight: '500', marginTop: '2px', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{product.chinese_name}</span>}
                        </div>
                    </div>
                </td>
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)', fontSize: '15px', fontWeight: '600', color: 'var(--accent-blue-text, inherit)', fontVariantNumeric: 'tabular-nums' }}>
                    <CopyableText text={product.part_no} label="Part No." />
                </td>
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)', color: 'var(--table-text-secondary)', fontSize: '15px', fontWeight: '500' }}>{catName}</td>
                {track_warehouse_locations && (
                    <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)' }}><code style={{ background: 'var(--badge-blue-bg, var(--bg-secondary))', color: 'var(--badge-blue-text, var(--primary))', border: '1px solid var(--badge-blue-border, transparent)', padding: '3px 8px', borderRadius: '4px', fontSize: '13px', fontWeight: 500 }}>{product.address || '—'}</code></td>
                )}
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)', textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: '1.2', padding: '4px 10px', borderRadius: '6px', backgroundColor: stockBadgeBg, color: stockColor, border: `1px solid ${stockBorder}`, minWidth: '54px', fontVariantNumeric: 'tabular-nums' }}>
                        <span style={{ fontSize: '14px', fontWeight: '600' }}>{product.stock}</span>
                        <span style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '600' }}>
                            {product.uom ? product.uom.replace(/^.*\/\s*/, '') : 'Units'}
                        </span>
                    </div>
                </td>
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)', color: 'var(--text-primary)', fontWeight: '600', fontSize: '15px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatPrice(product.price1, {})}</td>
                {enable_dual_pricing && (
                    <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)', fontWeight: '600', fontSize: '15px', color: 'var(--accent-blue-text, var(--primary))', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatPrice(product.price2, {})}</td>
                )}
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)', fontWeight: '600', fontSize: '15px', color: hasPoPrice(product.po_price) ? 'var(--text-primary)' : 'var(--table-text-secondary)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }} title={hasPoPrice(product.po_price) ? undefined : 'No P.O. price: typed at a P.O. checkout'}>{hasPoPrice(product.po_price) ? formatPrice(product.po_price, {}) : '—'}</td>
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle)' }}>
                    <div style={{ display: 'inline-flex', gap: '6px', flexWrap: 'nowrap', alignItems: 'center' }}>
                        <span 
                            style={{ 
                                backgroundColor: statusBg, 
                                color: statusText, 
                                border: `1px solid ${statusBorder}`,
                                padding: '4px 10px', 
                                borderRadius: '9999px', 
                                fontSize: '11px', 
                                fontWeight: '700',
                                letterSpacing: '0.3px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                whiteSpace: 'nowrap',
                                lineHeight: 1
                            }}
                        >
                            {finalStatusText}
                        </span>
                        {product.is_dead_stock && (
                            <span 
                                style={{ 
                                    backgroundColor: 'var(--badge-red-bg, #FFE4E6)', 
                                    color: 'var(--badge-red-text, #BE123C)', 
                                    border: '1px solid var(--badge-red-border, transparent)',
                                    padding: '4px 10px', 
                                    borderRadius: '9999px', 
                                    fontSize: '11px', 
                                    fontWeight: '700',
                                    letterSpacing: '0.3px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    whiteSpace: 'nowrap',
                                    lineHeight: 1
                                }}
                            >
                                Dead Stock
                            </span>
                        )}
                    </div>
                </td>
                <td style={{ padding: '12px 16px', borderBottom: '1px solid var(--table-border-subtle, #F1F5F9)', textAlign: 'center' }}>
                    <div className="flex items-center justify-center gap-1.5" style={{ position: 'relative' }}>
                        {/* Inline View Button */}
                        <button 
                            onClick={() => {
                                setOpenDropdownId(null);
                                onView(isVariantSubRow ? {
                                    ...product,
                                    category: product.category || parentProduct?.category,
                                    category_id: product.category_id || parentProduct?.category_id
                                } : product);
                            }} 
                            className="action-trigger-btn" 
                            aria-label="View Product Details" 
                            data-tooltip="View Details"
                        >
                            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                <circle cx="12" cy="12" r="3"></circle>
                            </svg>
                        </button>

                        {/* Three-dot Overflow Menu (Only shown if user has edit or delete permissions) */}
                        {hasRowActions && (
                            <div className="actions-dropdown-container">
                                <button 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenDropdownId(openDropdownId === product.id ? null : product.id);
                                    }} 
                                    className="action-trigger-btn" 
                                    aria-label="More actions" 
                                    aria-haspopup="true" 
                                    aria-expanded={openDropdownId === product.id ? "true" : "false"} 
                                    data-tooltip="More actions"
                                >
                                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                                        <circle cx="12" cy="5" r="2"></circle>
                                        <circle cx="12" cy="12" r="2"></circle>
                                        <circle cx="12" cy="19" r="2"></circle>
                                    </svg>
                                </button>
                                <div 
                                    className={`actions-dropdown-menu ${openDropdownId === product.id ? 'show' : ''}`} 
                                    role="menu"
                                    style={{
                                        position: 'absolute',
                                        right: 0,
                                        ...(isBottomRow ? { bottom: 'calc(100% + 6px)', top: 'auto' } : { top: 'calc(100% + 6px)', bottom: 'auto' }),
                                        zIndex: 9999,
                                        background: 'var(--bg-card)',
                                        border: '1px solid var(--border)',
                                        borderRadius: '8px',
                                        boxShadow: 'var(--shadow-lg)',
                                        padding: '6px',
                                        minWidth: '160px',
                                    }}
                                >
                                    {canEdit && (
                                        <>
                                            <button 
                                                onClick={() => {
                                                    setOpenDropdownId(null);
                                                    onEdit(product);
                                                }} 
                                                className="actions-dropdown-item" 
                                                role="menuitem"
                                            >
                                                <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                                    <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                                                </svg>
                                                Edit Product
                                            </button>
                                            <div className="actions-dropdown-divider" style={{ margin: '4px 0', borderTop: '1px solid var(--border, #E2E8F0)' }}></div>
                                            <button 
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenDropdownId(null);
                                                    onToggleStatus(product);
                                                }} 
                                                className={`actions-dropdown-item ${product.status === 'Disabled' ? 'enable' : 'disable'}`} 
                                                role="menuitem"
                                                style={{ color: product.status === 'Disabled' ? '#10B981' : '#EF4444' }}
                                            >
                                                {product.status === 'Disabled' ? (
                                                    <>
                                                        <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg> Enable Product
                                                    </>
                                                ) : (
                                                    <>
                                                        <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line></svg> Disable Product
                                                    </>
                                                )}
                                            </button>
                                        </>
                                    )}

                                    {canDelete && (
                                        <>
                                            {canEdit && <div className="actions-dropdown-divider" style={{ margin: '4px 0', borderTop: '1px solid var(--border, #E2E8F0)' }}></div>}
                                            <button 
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setOpenDropdownId(null);
                                                    onDelete(product);
                                                }} 
                                                className="actions-dropdown-item" 
                                                role="menuitem"
                                                style={{ color: '#EF4444' }}
                                            >
                                                <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <polyline points="3 6 5 6 21 6"></polyline>
                                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                                </svg>
                                                Delete Product
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </td>
            </tr>
        );
    };

    return (
        <>
            {/* Success Toast (Modern Clean Style - No Icon) */}
            {successMessage && (
                <div style={{
                    position: 'fixed', bottom: '24px', right: '24px', zIndex: 99999,
                    display: 'flex', alignItems: 'center',
                    background: 'var(--tooltip-bg, #0F172A)', color: '#F5F5F7',
                    padding: '11px 20px', borderRadius: '12px',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3), 0 8px 10px -6px rgba(0, 0, 0, 0.15)',
                    fontSize: '13.5px', fontWeight: 600,
                    fontFamily: 'var(--font-ui)',
                    letterSpacing: '-0.1px',
                    pointerEvents: 'auto',
                    animation: 'toast-slide-up 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards'
                }}>
                    <span>{successMessage}</span>
                </div>
            )}

            {/* Filters */}
            <div className="card" style={{ marginBottom: '16px' }}>
                <div className="table-filters" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
                        <svg style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', width: '18px', height: '18px', color: '#94A3B8' }} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                            <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                        </svg>
                        <input
                            type="text"
                            className="form-control table-search-input"
                            placeholder="Search by part number or name..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            style={{ paddingLeft: '44px' }}
                        />
                    </div>
                    <div style={{ width: '180px' }}>
                        <IOSSelect
                            value={categoryId}
                            onChange={(e) => setCategoryId(e.target.value)}
                            options={[{ value: '', label: 'All Categories' }, ...categories.map(c => ({ value: c.id, label: c.name }))]}
                        />
                    </div>
                    <div style={{ width: '150px' }}>
                        <IOSSelect
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            options={[
                                { value: 'All', label: 'All Status' },
                                { value: 'Active', label: 'Active' },
                                { value: 'Low Stock', label: 'Low Stock' },
                                { value: 'No Stock', label: 'No Stock' },
                                { value: 'Disabled', label: 'Disabled' },
                                { value: 'Dead Stock', label: 'Dead Stock' },
                                { value: 'No Name/Part No', label: 'No Name / Part No' }
                            ]}
                        />
                    </div>
                    <div style={{ width: '160px' }}>
                        <IOSSelect
                            value={sortOption || 'Default'}
                            onChange={(e) => setSortOption(e.target.value)}
                            options={[
                                { value: 'Default', label: 'Sort: Default' },
                                { value: 'Name: A-Z', label: 'Name (A-Z)' },
                                { value: 'Name: Z-A', label: 'Name (Z-A)' }
                            ]}
                        />
                    </div>
                </div>
            </div>

            {/* Products Table */}
            <div className="card table-card" style={{ overflow: 'visible', paddingBottom: '120px' }}>
                <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                    <table className="data-table" style={{ minWidth: '780px', width: '100%' }}>
                        <thead style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--table-text-secondary, #64748B)', borderBottom: '2px solid var(--table-border)', background: 'var(--table-header-bg)' }}>
                            <tr>
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'left' }}>Product / Brand</th>
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'left' }}>Part No.</th>
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'left' }}>Category</th>
                                {track_warehouse_locations && (
                                    <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'left' }}>Address</th>
                                )}
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>Stock</th>
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>{price1_label || 'Original Price'}</th>
                                {enable_dual_pricing && (
                                    <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>{price2_label || 'Retail Price'}</th>
                                )}
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'right' }}>P.O. Price</th>
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'left' }}>Status</th>
                                <th style={{ padding: '12px 16px', fontWeight: '600', textAlign: 'center' }}>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr><td colSpan={8 + (track_warehouse_locations ? 1 : 0) + (enable_dual_pricing ? 1 : 0)} style={{ padding: '32px' }}><LoadingSpinner text="Loading catalog items..." minHeight="100px" /></td></tr>
                            ) : products.length === 0 ? (
                                <tr><td colSpan={8 + (track_warehouse_locations ? 1 : 0) + (enable_dual_pricing ? 1 : 0)} className="py-8 text-center text-xs font-semibold text-slate-400">No products found matching criteria.</td></tr>
                            ) : (() => {
                                const visibleRows = [];
                                products.forEach((p) => {
                                    if (matchesStatusFilter(p, statusFilter)) {
                                        visibleRows.push({ product: p, isVariantSubRow: false, parentProduct: null });
                                    }
                                    if (p.variants && p.variants.length > 0) {
                                        p.variants.forEach((v) => {
                                            if (matchesStatusFilter(v, statusFilter)) {
                                                visibleRows.push({ product: v, isVariantSubRow: true, parentProduct: p });
                                            }
                                        });
                                    }
                                });

                                return visibleRows.map(({ product, isVariantSubRow, parentProduct }, idx) => {
                                    const isBottomRow = idx >= visibleRows.length - 2 && visibleRows.length > 2;
                                    return renderRow(product, isVariantSubRow, idx > 0, parentProduct, isBottomRow);
                                });
                            })()}
                        </tbody>
                    </table>
                </div>
            </div>
        </>
    );
}
