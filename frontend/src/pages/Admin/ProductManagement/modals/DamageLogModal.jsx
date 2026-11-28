import React from 'react';

export default function DamageLogModal({ isOpen, onClose, onSubmit, product, damageQty, setDamageQty, damageReason, setDamageReason, errorMessage, isSubmitting = false }) {
    if (!isOpen || !product) return null;

    return (
        <div className="modal-overlay">
            <div className="modal-card" style={{ maxWidth: '400px' }}>
                <div className="modal-header">
                    <h3 className="modal-title">Log Damaged Stock</h3>
                    <button onClick={onClose} className="modal-close" disabled={isSubmitting}>✕</button>
                </div>

                <form onSubmit={onSubmit}>
                    <div className="p-6 flex flex-col gap-4">
                        {errorMessage && (
                            <div className="p-2.5 rounded text-[11px] font-bold" style={{ background: 'var(--danger-light, #FEF2F2)', border: '1px solid rgba(239, 68, 68, 0.25)', color: 'var(--danger, #991B1B)' }}>{errorMessage}</div>
                        )}

                        <div>
                            <label className="text-[10px] font-bold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-secondary, #64748B)' }}>Target Product</label>
                            <div className="p-3 rounded-lg" style={{ background: 'var(--bg-secondary, #F8FAFC)', border: '1px solid var(--border, #E2E8F0)' }}>
                                <span className="text-xs font-bold block" style={{ color: 'var(--text-primary, #1E293B)' }}>{product.name}</span>
                                {product.chinese_name && <span className="text-[10px] font-medium block mt-0.5" style={{ color: 'var(--text-muted, #94A3B8)' }}>{product.chinese_name}</span>}
                                <span className="text-[10px] font-bold block uppercase mt-0.5" style={{ color: 'var(--text-secondary, #64748B)' }}>
                                    Part: {product.part_no} | Current Stock: {product.stock}
                                </span>
                            </div>
                        </div>

                        <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Damaged Qty *</label>
                            <input
                                type="number" required min="1" max={product.stock}
                                value={damageQty}
                                onChange={(e) => setDamageQty(parseInt(e.target.value) || 1)}
                                className="w-full p-2 border border-slate-250 rounded text-xs focus:outline-none focus:border-blue-500"
                                disabled={isSubmitting}
                            />
                        </div>

                        <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Damage Reason / Notes *</label>
                            <input
                                type="text" required placeholder="e.g. Cracked during delivery"
                                value={damageReason}
                                onChange={(e) => setDamageReason(e.target.value)}
                                className="w-full p-2 border border-slate-250 rounded text-xs focus:outline-none focus:border-blue-500"
                                disabled={isSubmitting}
                            />
                        </div>
                    </div>

                    <div className="modal-footer flex justify-end gap-3">
                        <button type="button" onClick={onClose} className="btn btn-secondary px-4 py-2 rounded text-xs font-bold" disabled={isSubmitting}>Cancel</button>
                        <button type="submit" className="px-4 py-2 bg-rose-600 text-white rounded text-xs font-bold hover:bg-rose-700 disabled:opacity-50 flex items-center gap-1.5" disabled={isSubmitting}>
                            {isSubmitting ? (
                                <>
                                    <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" style={{ width: '12px', height: '12px', borderWidth: '2px' }}></span>
                                    Logging Damage...
                                </>
                            ) : (
                                'Log Damage'
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
