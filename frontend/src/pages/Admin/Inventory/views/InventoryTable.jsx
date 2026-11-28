import React from 'react';
import LoadingSpinner from '../../../../shared/components/LoadingSpinner';
import useDisplayChineseNames from '../../../../shared/hooks/useDisplayChineseNames';
import useSystemSettings from '../../../../shared/hooks/useSystemSettings';
import { matchesStatusFilter } from '../../../../shared/utils/skuHelpers';
import CopyableText from '../../../../shared/components/CopyableText';
import FormattedProductName from '../../../../shared/components/FormattedProductName';
import TablePagination from '../../../../shared/components/TablePagination';
import { formatPrice, hasPrice, hasPoPrice } from '../../../../shared/utils/price';

export default function InventoryTable({ products, loading, handleViewProduct, pagination, statusFilter, onPageChange, perPage, onPerPageChange, highlightedId = null }) {
    const showChineseNames = useDisplayChineseNames();
    const { track_warehouse_locations, enable_dual_pricing, price1_label, price2_label } = useSystemSettings();
    const renderRow = (item, isVariant, baseIndex, parentProduct) => {
        const alertLevel = item.alert_limit || 5;
        const isOutOfStock = item.stock === 0;
        const isLowStock = item.stock > 0 && item.stock <= alertLevel;

        let stockStatusText = 'Active';
        let statusBg = 'var(--badge-green-bg, #DCFCE7)';
        let statusText = 'var(--badge-green-text, #15803D)';
        let statusBorder = 'var(--badge-green-border, transparent)';
        let stockBadgeBg = 'var(--badge-green-bg, #F0FDF4)';
        let stockColor = 'var(--badge-green-text, #15803D)';
        let stockBorder = 'var(--badge-green-border, transparent)';

        if (isOutOfStock) {
            stockStatusText = 'No Stock';
            statusBg = 'var(--badge-red-bg, #FEE2E2)';
            statusText = 'var(--badge-red-text, #B91C1C)';
            statusBorder = 'var(--badge-red-border, transparent)';
            stockBadgeBg = 'var(--badge-red-bg, #FEF2F2)';
            stockColor = 'var(--badge-red-text, #EF4444)';
            stockBorder = 'var(--badge-red-border, transparent)';
        } else if (isLowStock) {
            stockStatusText = 'Low Stock';
            statusBg = 'var(--badge-amber-bg, #FEF3C7)';
            statusText = 'var(--badge-amber-text, #B45309)';
            statusBorder = 'var(--badge-amber-border, transparent)';
            stockBadgeBg = 'var(--badge-amber-bg, #FEFCE8)';
            stockColor = 'var(--badge-amber-text, #D97706)';
            stockBorder = 'var(--badge-amber-border, transparent)';
        }

        // Only override the STATUS column badge when Disabled (stock badge remains based on actual stock count)
        if (item.status === 'Disabled') {
            stockStatusText = 'Disabled';
            statusBg = 'var(--badge-red-bg, #FEE2E2)';
            statusText = 'var(--badge-red-text, #DC2626)';
            statusBorder = 'var(--badge-red-border, transparent)';
        }

        const variantOptionText = item.variant_options?.map(o => o.value).join(', ')
            || item.variantOptions?.map(o => o.value).join(', ');

        const hasDamaged = (item.damaged || 0) > 0;
        const damagedBg = hasDamaged ? 'var(--badge-red-bg, #FEE2E2)' : 'var(--badge-neutral-bg, var(--bg-secondary))';
        const damagedColor = hasDamaged ? 'var(--badge-red-text, #B91C1C)' : 'var(--badge-neutral-text, var(--text-secondary))';
        const damagedBorder = hasDamaged ? 'var(--badge-red-border, var(--border))' : 'var(--badge-neutral-border, var(--border))';

        const isHighlighted = highlightedId === item.id;

        return (
            <tr
                key={item.id}
                data-product-id={item.id}
                style={{
                    ...(!isVariant && baseIndex > 0 ? { borderTop: '2px solid var(--border)' } : {}),
                    // Opened from a stock-alert notification.
                    ...(isHighlighted ? {
                        backgroundColor: 'rgba(59, 130, 246, 0.08)',
                        animation: 'highlightPulse 1s ease-in-out',
                    } : {}),
                    transition: 'background-color 0.3s ease',
                }}
            >
                <td style={{ fontSize: '15px', maxWidth: '220px', overflow: 'hidden' }}>
                    {isVariant ? (
                        <>
                            <FormattedProductName
                                name={item.name || parentProduct?.name || '—'}
                                variantOption={variantOptionText}
                                brand={item.brand || parentProduct?.brand}
                                blockVariant={true}
                                style={{ fontSize: '15px' }}
                            />
                            {showChineseNames && (item.chinese_name || parentProduct?.chinese_name) && <span className="chinese-subtitle" style={{ fontSize: '12px', fontWeight: 500, color: 'var(--table-text-secondary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.chinese_name || parentProduct?.chinese_name}</span>}
                        </>
                    ) : (
                        <>
                            <FormattedProductName
                                name={item.name || '—'}
                                brand={item.brand}
                                blockVariant={false}
                                style={{ fontSize: '15px' }}
                            />
                            {showChineseNames && <span className="chinese-subtitle" style={{ fontSize: '12px', fontWeight: 500, color: 'var(--table-text-secondary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.chinese_name || ''}</span>}
                        </>
                    )}
                </td>
                <td style={{ fontSize: '15px', fontWeight: 600, color: 'var(--accent-blue-text, inherit)', fontVariantNumeric: 'tabular-nums' }}>
                    <CopyableText text={item.part_no} label="Part No." />
                </td>
                <td style={{ fontSize: '15px', fontWeight: 500, color: 'var(--table-text-secondary)' }}>{item.category?.name || parentProduct?.category?.name || 'Unassigned'}</td>
                {track_warehouse_locations && (
                    <td><code style={{ background: 'var(--badge-blue-bg, var(--bg-secondary))', color: 'var(--badge-blue-text, var(--primary))', border: '1px solid var(--badge-blue-border, transparent)', padding: '3px 8px', borderRadius: '4px', fontSize: '13px', fontWeight: 500 }}>{item.address || '—'}</code></td>
                )}
                <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: '1.2', padding: '4px 10px', borderRadius: '6px', backgroundColor: stockBadgeBg, color: stockColor, border: `1px solid ${stockBorder}`, minWidth: '54px', fontVariantNumeric: 'tabular-nums' }}>
                        <span style={{ fontSize: '14px', fontWeight: '600' }}>{item.stock}</span>
                        <span style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '600' }}>
                            {item.uom ? item.uom.replace(/^.*\/\s*/, '') : 'Units'}
                        </span>
                    </div>
                </td>
                <td style={{ fontWeight: 600, fontSize: '15px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }} title={hasPrice(item.price1) ? undefined : 'No price set'}>{formatPrice(item.price1, {})}</td>
                {enable_dual_pricing && (
                    <td style={{ fontWeight: 600, fontSize: '15px', color: hasPrice(item.price2) ? 'var(--accent-blue-text, var(--primary))' : 'var(--table-text-secondary)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }} title={hasPrice(item.price2) ? undefined : 'No price set'}>{formatPrice(item.price2, {})}</td>
                )}
                <td style={{ fontWeight: 600, fontSize: '15px', color: hasPoPrice(item.po_price) ? 'var(--text-primary)' : 'var(--table-text-secondary)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }} title={hasPoPrice(item.po_price) ? undefined : 'No P.O. price: typed at a P.O. checkout'}>{hasPoPrice(item.po_price) ? formatPrice(item.po_price, {}) : '—'}</td>
                <td style={{ whiteSpace: 'nowrap', textAlign: 'right', fontSize: '15px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{item.sales_count || 0} sold</td>
                <td>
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
                            {stockStatusText}
                        </span>
                        {item.is_dead_stock && (
                            <span className="badge" style={{ backgroundColor: 'var(--badge-red-bg, var(--danger-light))', color: 'var(--badge-red-text, var(--danger))', border: '1px solid var(--badge-red-border, rgba(239,68,68,0.3))', padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: '700', whiteSpace: 'nowrap' }}>
                                Dead Stock
                            </span>
                        )}
                    </div>
                </td>
                <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: '1.2', padding: '4px 10px', borderRadius: '6px', backgroundColor: damagedBg, color: damagedColor, minWidth: '54px', border: `1px solid ${damagedBorder}`, fontVariantNumeric: 'tabular-nums' }}>
                        <span style={{ fontSize: '14px', fontWeight: '600' }}>{item.damaged || 0}</span>
                        <span style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: '600' }}>Damaged</span>
                    </div>
                </td>
                <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                        <button className="action-trigger-btn" aria-label="View Product Details" data-tooltip="View Details" onClick={() => handleViewProduct(isVariant ? parentProduct : item)}>
                            <svg viewBox="0 0 24 24" style={{ width: '16px', height: '16px', fill: 'none', stroke: 'currentColor', strokeWidth: 2 }}>
                                <path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
                                <path d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>
                            </svg>
                        </button>
                    </div>
                </td>
            </tr>
        );
    };

    return (
        <div className="card table-card">
            <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                <table className="data-table" style={{ minWidth: '850px', width: '100%' }}>
                    <thead>
                        <tr>
                            <th style={{ textAlign: 'left' }}>Product / Brand</th>
                            <th style={{ textAlign: 'left' }}>Part No.</th>
                            <th style={{ textAlign: 'left' }}>Category</th>
                            {track_warehouse_locations && (
                                <th style={{ textAlign: 'left' }}>Address</th>
                            )}
                            <th style={{ textAlign: 'right' }}>Stock</th>
                            <th style={{ textAlign: 'right' }}>{price1_label || 'Original Price'}</th>
                            {enable_dual_pricing && (
                                <th style={{ textAlign: 'right' }}>{price2_label || 'Retail Price'}</th>
                            )}
                            <th style={{ textAlign: 'right' }}>P.O. Price</th>
                            <th style={{ textAlign: 'right' }}>Sales</th>
                            <th style={{ textAlign: 'left' }}>Status</th>
                            <th style={{ textAlign: 'center' }}>Damaged</th>
                            <th style={{ textAlign: 'center' }}>View</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={10 + (track_warehouse_locations ? 1 : 0) + (enable_dual_pricing ? 1 : 0)} style={{ padding: '32px' }}>
                                    <LoadingSpinner text="Loading product inventory dataset..." minHeight="100px" />
                                </td>
                            </tr>
                        ) : products.length === 0 ? (
                            <tr>
                                <td colSpan={10 + (track_warehouse_locations ? 1 : 0) + (enable_dual_pricing ? 1 : 0)} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '32px' }}>
                                    No inventory items found.
                                </td>
                            </tr>
                        ) : (
                            products.map((p, index) => {
                                const showParent = matchesStatusFilter(p, statusFilter);
                                const matchingVariants = p.variants ? p.variants.filter(v => matchesStatusFilter(v, statusFilter)) : [];
                                
                                if (!showParent && matchingVariants.length === 0) return null;

                                return (
                                    <React.Fragment key={`group-${p.id}`}>
                                        {showParent && renderRow(p, false, index, p)}
                                        {matchingVariants.map(v => renderRow(v, true, index, p))}
                                    </React.Fragment>
                                );
                            })
                        )}
                    </tbody>
                    {!loading && products.length > 0 && (() => {
                        let totalStock = 0;
                        let totalSold = 0;
                        let totalDamaged = 0;

                        products.forEach(p => {
                            const hasVariants = p.variants && p.variants.length > 0;
                            if (hasVariants) {
                                p.variants.forEach(v => {
                                    if (matchesStatusFilter(v, statusFilter)) {
                                        totalStock += Number(v.stock || 0);
                                        totalSold += Number(v.sales_count || 0);
                                        totalDamaged += Number(v.damaged || 0);
                                    }
                                });
                                // If base parent itself has independent stock/damaged
                                if (matchesStatusFilter(p, statusFilter) && Number(p.stock || 0) > 0) {
                                    totalStock += Number(p.stock || 0);
                                    totalDamaged += Number(p.damaged || 0);
                                }
                            } else {
                                if (matchesStatusFilter(p, statusFilter)) {
                                    totalStock += Number(p.stock || 0);
                                    totalSold += Number(p.sales_count || 0);
                                    totalDamaged += Number(p.damaged || 0);
                                }
                            }
                        });

                        return (
                            <tfoot>
                                <tr style={{ borderTop: '2.5px solid var(--border)', background: 'var(--bg-secondary)', fontWeight: 'bold' }}>
                                    <td style={{ padding: '16px', color: 'var(--text-primary)', fontSize: '13px', fontWeight: 800 }}>Total:</td>
                                    <td></td>
                                    <td></td>
                                    {track_warehouse_locations && <td></td>}
                                    <td style={{ padding: '16px', textAlign: 'right', color: 'var(--text-primary)' }}>
                                        <span style={{ fontSize: '13px', fontWeight: 800 }}>{totalStock}</span>
                                        <span style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.5px', marginLeft: '4px' }}>Units</span>
                                    </td>
                                    <td style={{ padding: '16px' }}></td>
                                    {enable_dual_pricing && <td style={{ padding: '16px' }}></td>}
                                    <td style={{ padding: '16px' }}></td>
                                    <td style={{ padding: '16px', textAlign: 'right', color: 'var(--accent-blue-text, var(--primary))', fontSize: '13px', fontWeight: 800, whiteSpace: 'nowrap' }}>{totalSold} sold</td>
                                    <td style={{ padding: '16px' }}></td>
                                    <td style={{ padding: '16px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                        <span style={{ fontSize: '13px', fontWeight: 800, color: totalDamaged > 0 ? 'var(--accent-red-text, var(--danger))' : 'inherit' }}>{totalDamaged}</span>
                                        <span style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.5px', marginLeft: '4px', color: totalDamaged > 0 ? 'var(--accent-red-text, var(--danger))' : 'inherit' }}>Damaged</span>
                                    </td>
                                    <td style={{ padding: '16px' }}></td>
                                </tr>
                            </tfoot>
                        );
                    })()}
                </table>
            </div>
            
            {pagination && (
                <TablePagination
                    currentPage={pagination.current_page}
                    totalItems={pagination.total}
                    perPage={perPage || pagination.per_page || 20}
                    onPageChange={(newPage) => onPageChange && onPageChange(newPage)}
                    onPerPageChange={(newLimit) => onPerPageChange && onPerPageChange(newLimit)}
                    label="inventory items"
                />
            )}
        </div>
    );
}
