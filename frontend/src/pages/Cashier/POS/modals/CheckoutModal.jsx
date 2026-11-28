import React, { useState, useEffect } from 'react';
import FormattedProductName from '../../../../shared/components/FormattedProductName';
import IOSSelect from '../../../../shared/components/IOSSelect';
import { printUnifiedReceipt } from '../../../../utils/printReceipt';
import { getLineItemName, getLineItemPartNo, getLineItemUnit } from '../../../../shared/utils/lineItemDisplay';
import api from '../../../../shared/api';
import { hasPoPrice } from '../../../../shared/utils/price';

// Pending order: paid later, every line sold at the P.O. price.
const PO_METHOD = 'P.O. (Pending)';

const docTypeOptions = [
    { value: 'S.I.', label: 'S.I. (Sales Invoice)' },
    { value: 'D.R.', label: 'D.R. (Delivery Receipt)' },
    { value: 'C.R.', label: 'C.R. (Collection Receipt)' }
];

const paymentMethodOptions = [
    { value: 'Cash', label: 'Cash' },
    { value: 'GCash', label: 'GCash' },
    { value: 'Bank Transfer', label: 'Bank Transfer' },
    { value: 'Cheque', label: 'Cheque' },
    { value: 'P.O. (Pending)', label: 'P.O. (Pending)' }
];

export default function CheckoutModal({ 
    isOpen, 
    onClose, 
    cart, 
    cartTotals, 
    poPricing,
    setItemDiscount,
    orderDiscountType,
    setOrderDiscountType,
    orderDiscountVal,
    setOrderDiscountVal,
    processCheckout, 
    fmt 
}) {
    const [docType, setDocType] = useState('S.I.');
    const [siNo, setSiNo] = useState('');
    const [siNumberingMode, setSiNumberingMode] = useState('manual');
    const [nextNumbers, setNextNumbers] = useState({ 'S.I.': '', 'D.R.': '', 'C.R.': '' });
    const [paymentMethod, setPaymentMethod] = useState('Cash');
    // P.O.: true after a checkout attempt with a missing P.O. price (the empty boxes then turn red).
    const [poAttempted, setPoAttempted] = useState(false);

    // Choosing P.O. puts the cursor straight into the first P.O. price box that still needs a value.
    const firstMissingPoId = poPricing.poPriceMissing[0]?.id;
    const focusFirstPoPrice = () => {
        if (firstMissingPoId === undefined) return;
        const box = document.getElementById(`po-price-${firstMissingPoId}`);
        if (box) {
            box.scrollIntoView({ block: 'center', behavior: 'smooth' });
            box.focus();
        }
    };
    useEffect(() => {
        if (isOpen && paymentMethod === PO_METHOD) {
            const timer = setTimeout(focusFirstPoPrice, 60);
            return () => clearTimeout(timer);
        }
    // Only when the method changes (not on every keystroke in a box).
    // eslint-disable-next-line
    }, [isOpen, paymentMethod]);
    
    // Amount Tendered / Received Fields (Cash, GCash, Bank Transfer)
    const [amountTendered, setAmountTendered] = useState('');
    
    // Cheque Fields
    const [chequeNumber, setChequeNumber] = useState('');

    // Success & Error State
    const [checkoutSuccess, setCheckoutSuccess] = useState(false);
    const [completedTx, setCompletedTx] = useState(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [error, setError] = useState(null);
    // Live logo URL — always reflects current logo (never frozen per spec)
    const [logoUrl, setLogoUrl] = useState(null);

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (isOpen && !checkoutSuccess && !isProcessing && e.key === 'Enter') {
                if (document.activeElement && document.activeElement.tagName === 'TEXTAREA') return;
                // prevent default form submission if focused on something else to avoid double firing
                e.preventDefault();
                const btn = document.getElementById('submitCheckoutBtn');
                if (btn) btn.click();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, checkoutSuccess, isProcessing]);

    // Fetch live settings on mount
    useEffect(() => {
        api.get('/settings')
            .then(res => {
                const data = res.data || {};
                const logo = data.business_logo || null;
                if (logo) setLogoUrl(logo);
                localStorage.setItem('cached_business_info', JSON.stringify(data));
            })
            .catch(() => { /* logo silently absent */ });
    }, []);

    // Reset state & fetch SI preview when modal opens
    useEffect(() => {
        if (isOpen) {
            setDocType('S.I.');
            setPaymentMethod('Cash');
            poPricing.setPoMode(false);
            setPoAttempted(false);
            setAmountTendered('');
            setChequeNumber('');
            setCheckoutSuccess(false);
            setCompletedTx(null);
            setError(null);

            // Fetch current SI numbering preview silently
            api.get('/settings/si-preview')
                .then(res => {
                    const mode = res.data?.mode || 'manual';
                    const next = res.data?.next || {};
                    setSiNumberingMode(mode);
                    setNextNumbers(next);
                    if (mode === 'auto') {
                        setSiNo(next['S.I.'] || '');
                    } else {
                        setSiNo('');
                    }
                })
                .catch(() => {
                    setSiNumberingMode('manual');
                    setSiNo('');
                });
        }
    }, [isOpen]);

    // Update SI pre-fill when cashier changes docType in auto mode
    const handleDocTypeChange = (newDocType) => {
        const prevDocType = docType;
        setDocType(newDocType);
        if (siNumberingMode === 'auto') {
            const currentAutoVal = nextNumbers[prevDocType] || '';
            // If cashier hasn't typed a custom override, update to new docType's auto number
            if (!siNo || siNo === currentAutoVal) {
                setSiNo(nextNumbers[newDocType] || '');
            }
        }
    };

    if (!isOpen) return null;

    const isPo = paymentMethod === PO_METHOD;
    // Choosing P.O. switches the whole cart to P.O. prices; any other method goes back to Price 1 / 2.
    const choosePaymentMethod = (method) => {
        setPaymentMethod(method);
        poPricing.setPoMode(method === PO_METHOD);
        setPoAttempted(false);
        setError(null);
    };

    const tenderedVal = parseFloat(amountTendered || 0);
    const changeDue = Math.max(0, tenderedVal - cartTotals.total);
    const isChangeSufficient = ['Cash', 'GCash', 'Bank Transfer', 'Cheque'].includes(paymentMethod) ? (tenderedVal >= cartTotals.total) : true;
    const changeDueColor = isChangeSufficient ? 'var(--success, #10B981)' : 'var(--danger, #EF4444)';
    const changeDueBg = isChangeSufficient ? 'var(--success-light, #ECFDF5)' : 'var(--danger-light, #FEF2F2)';

    const handleCheckout = async () => {
        setError(null);
        let paymentData = {};
        
        if (['Cash', 'GCash', 'Bank Transfer', 'Cheque'].includes(paymentMethod)) {
            if (paymentMethod === 'Cheque' && !chequeNumber.trim()) {
                setError("Please enter the Cheque Number.");
                return;
            }
            if (tenderedVal < cartTotals.total) {
                const methodLabel = paymentMethod === 'Cash' ? 'Cash' : paymentMethod === 'Cheque' ? 'Cheque / Cash' : paymentMethod;
                setError(`${methodLabel} amount received is less than the total due.`);
                return;
            }
            paymentData = {
                method: paymentMethod,
                amount_tendered: tenderedVal,
                change: changeDue,
                ...(paymentMethod === 'Cheque' ? { cheque_number: chequeNumber.trim() } : {})
            };
        } else {
            if (isPo && poPricing.poPriceMissing.length > 0) {
                const count = poPricing.poPriceMissing.length;
                setPoAttempted(true);
                setError(`Enter the P.O. price for ${count} ${count === 1 ? 'item' : 'items'} (highlighted in red).`);
                focusFirstPoPrice();
                return;
            }
            paymentData = { method: paymentMethod };
        }

        if (siNumberingMode === 'manual' && !siNo.trim()) {
            const docLabel = docType === 'D.R.' ? 'Delivery Receipt No.' : docType === 'C.R.' ? 'Collection Receipt No.' : 'Sales Invoice No.';
            setError(`Please enter the physical ${docLabel} from your paper booklet.`);
            return;
        }

        setIsProcessing(true);
        try {
            const isAutoSeries = siNumberingMode === 'auto' && (!siNo.trim() || siNo.trim() === (nextNumbers[docType] || ''));
            const payload = {
                doc_type: docType,
                si_no: isAutoSeries ? null : (siNo.trim() || null),
                payment: paymentData
            };

            const res = await processCheckout(payload);
            if (res.success) {
                setCompletedTx(res.transaction);
                setCheckoutSuccess(true);
            } else {
                setError("Checkout failed: " + res.error);
            }
        } finally {
            setIsProcessing(false);
        }
    };

    const handlePrint = () => {
        if (!completedTx) return;

        const userStr = (sessionStorage.getItem('auth_user') ?? localStorage.getItem('auth_user'));
        const user = userStr ? JSON.parse(userStr) : {};
        const cashierName = user.full_name || user.name || 'Cashier';

        // Map items structured for printUnifiedReceipt
        const mappedItems = (completedTx.items || []).map(item => ({
            name: getLineItemName(item),
            partNo: getLineItemPartNo(item),
            qty: item.qty,
            price: item.price,
            unit: getLineItemUnit(item)
        }));

        printUnifiedReceipt({
            type: 'Sales',
            invoiceNo: completedTx.si_no || completedTx.receipt_number,
            date: new Date(completedTx.created_at || completedTx.date || Date.now()).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }),
            customer: completedTx.customer?.name || 'Walk-in',
            phone: completedTx.customer?.phone || '',
            buyerTin: completedTx.customer_tin || completedTx.customer?.tin || '',
            buyerAddress: completedTx.customer_address || completedTx.customer?.address || '',
            items: mappedItems,
            total: completedTx.amount,
            // Every peso discount on this invoice: the order discount plus each line's item discount.
            discountAmount: Number(completedTx.discount_amount || 0)
                + (completedTx.items || []).reduce((sum, item) => sum + Number(item.discount || 0), 0),
            payment: completedTx.payment_method,
            tendered: completedTx.amount_tendered || 0,
            change: Math.max(0, (completedTx.amount_tendered || 0) - completedTx.amount),
            servedBy: completedTx.cashier?.full_name || completedTx.cashier?.name || cashierName,
            docType: completedTx.doc_type || docType,
            // BIR compliance: use frozen snapshot from this transaction;
            // fall back to empty object for legacy transactions with no snapshot.
            businessInfo: completedTx.business_snapshot || {},
            // Logo is always the current live logo — never frozen per spec.
            logoUrl: logoUrl,
        });
    };

    const handleCloseSuccess = () => {
        setCheckoutSuccess(false);
        setCompletedTx(null);
        setDocType('S.I.');
        setPaymentMethod('Cash');
        setAmountTendered('');
        setChequeNumber('');
        onClose();
    };

    if (checkoutSuccess && completedTx) {
        const userStr = (sessionStorage.getItem('auth_user') ?? localStorage.getItem('auth_user'));
        const user = userStr ? JSON.parse(userStr) : {};
        const cashierName = completedTx.cashier?.full_name || completedTx.cashier?.name || user.full_name || user.name || 'Cashier';
        const checkerName = completedTx.checker?.name || completedTx.checker?.checker_name || null;
        const buyerTin = completedTx.customer_tin || completedTx.customer?.tin || '';
        const buyerAddress = completedTx.customer_address || completedTx.customer?.address || '';
        
        // Business info from snapshot
        let cachedBiz = {};
        try {
            const stored = localStorage.getItem('cached_business_info');
            if (stored) cachedBiz = JSON.parse(stored);
        } catch (e) { /* ignore */ }
        const biz = completedTx.business_snapshot || cachedBiz || {};
        const bizName = biz.business_name || 'ZTG HEAVY EQUIPMENT PARTS';
        const bizBranch = biz.branch_location || '';
        const bizAddress = biz.address || '';
        const bizTin = biz.tin ? `TIN: ${biz.tin}` : '';
        const bizContact = biz.contact_number ? `Tel: ${biz.contact_number}` : '';

        // Format dates
        const dateStr = new Date(completedTx.created_at || completedTx.date || Date.now()).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

        // Calculate VAT details
        const totalVal = parseFloat(completedTx.amount || 0);
        const taxRate = parseFloat(biz.tax_rate || '12') || 12;
        const taxDivisor = 1 + (taxRate / 100);
        const vatableSales = totalVal / taxDivisor;
        const vatAmount = totalVal - vatableSales;
        const discountAmount = Number(completedTx.discount_amount || cartTotals.discount || 0);
        const subtotalVal = totalVal + discountAmount;

        return (
            <div className="modal-overlay" style={{ display: 'flex', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, alignItems: 'center', justifyContent: 'center' }}>
                <div id="ztg-receipt-modal" style={{
                    background: 'white',
                    borderRadius: '20px',
                    width: '100%',
                    maxWidth: '620px',
                    margin: '20px',
                    boxShadow: '0 25px 60px rgba(0,0,0,0.18)',
                    overflow: 'hidden',
                    position: 'relative',
                    color: '#1E293B',
                    maxHeight: '92vh',
                    display: 'flex',
                    flexDirection: 'column'
                }}>
                    {/* Success Header Banner */}
                    <div className="receipt-header-banner" style={{
                        padding: '14px 24px',
                        background: '#F8FAFC',
                        borderBottom: '1px solid #E2E8F0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textAlign: 'center',
                        flexDirection: 'column',
                        gap: '6px'
                    }}>
                        <div style={{
                            width: '32px', height: '32px',
                            background: '#F0FDF4',
                            borderRadius: '50%',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            border: '1px solid #22C55E',
                            flexShrink: 0
                        }}>
                            <svg viewBox="0 0 24 24" style={{ width: '18px', height: '18px', fill: 'none', stroke: '#15803D', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                                <polyline points="20 6 9 17 4 12"></polyline>
                            </svg>
                        </div>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: '700', color: '#0F172A' }}>Transaction Successful</h3>
                            <p style={{ margin: '2px 0 0 0', fontSize: '12px', color: '#64748B' }}>
                                Receipt / {completedTx.doc_type || docType} No: <strong style={{ color: '#0F172A', fontWeight: 700 }}>{completedTx.si_no || completedTx.receipt_number}</strong>
                            </p>
                        </div>
                    </div>

                    {/* Receipt Body */}
                    <div className="receipt-modal-body" style={{ padding: '16px 24px 20px', background: '#FFFFFF', overflowY: 'auto', flex: 1 }}>
                        {/* Receipt Paper */}
                        <div className="receipt-paper" style={{
                            background: '#FAFAFA',
                            border: '1px solid #E8ECF0',
                            borderRadius: '12px',
                            marginBottom: '16px',
                            overflow: 'hidden'
                        }}>
                            {/* Company Header */}
                            <div className="receipt-company-header" style={{
                                background: '#F1F5F9',
                                padding: '14px 20px',
                                textAlign: 'center',
                                borderBottom: '1px dashed #CBD5E1'
                            }}>
                                <p style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', letterSpacing: '0.8px', margin: '0 0 3px' }}>{bizName}</p>
                                {bizBranch && <p style={{ fontSize: '11px', color: '#475569', margin: '0 0 2px', fontWeight: 600 }}>{bizBranch}</p>}
                                {bizAddress && <p style={{ fontSize: '11px', color: '#64748B', margin: '0 0 2px' }}>{bizAddress}</p>}
                                <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', fontSize: '10.5px', color: '#64748B', flexWrap: 'wrap' }}>
                                    {bizTin && <span>{bizTin}</span>}
                                    {bizContact && <span>{bizContact}</span>}
                                </div>
                                <p style={{ fontSize: '11px', color: '#2563EB', fontWeight: 700, margin: '6px 0 0', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    Official {completedTx.doc_type === 'D.R.' ? 'Delivery Receipt' : completedTx.doc_type === 'C.R.' ? 'Collection Receipt' : 'Sales Invoice'}
                                </p>
                            </div>

                            {/* Receipt Content */}
                            <div className="receipt-content-area" style={{ padding: '16px 20px', background: '#FAFAFA' }}>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 16px', marginBottom: '14px', fontSize: '12.5px' }}>
                                    <div>
                                        <span style={{ color: '#64748B', fontSize: '11.5px' }}>Date &amp; Time:</span>
                                        <div style={{ fontWeight: '600', color: '#1E293B' }}>{dateStr}</div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <span style={{ color: '#64748B', fontSize: '11.5px' }}>Doc Type:</span>
                                        <div style={{ fontWeight: '700', color: '#2563EB' }}>{completedTx.doc_type || docType}</div>
                                    </div>
                                    <div>
                                        <span style={{ color: '#64748B', fontSize: '11.5px' }}>Cashier:</span>
                                        <div style={{ fontWeight: '600', color: '#1E293B' }}>{cashierName}</div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <span style={{ color: '#64748B', fontSize: '11.5px' }}>Customer:</span>
                                        <div style={{ fontWeight: '600', color: '#1E293B' }}>{completedTx.customer?.name || 'Walk-in'}</div>
                                    </div>
                                    {checkerName && (
                                        <div>
                                            <span style={{ color: '#64748B', fontSize: '11.5px' }}>Checker:</span>
                                            <div style={{ fontWeight: '600', color: '#1E293B' }}>{checkerName}</div>
                                        </div>
                                    )}
                                    {completedTx.customer?.phone && (
                                        <div style={{ textAlign: checkerName ? 'right' : 'left' }}>
                                            <span style={{ color: '#64748B', fontSize: '11.5px' }}>Phone:</span>
                                            <div style={{ fontWeight: '500', color: '#1E293B' }}>{completedTx.customer.phone}</div>
                                        </div>
                                    )}
                                    {(buyerTin || buyerAddress) && (
                                        <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: buyerTin && buyerAddress ? '1fr 1fr' : '1fr', gap: '6px 16px' }}>
                                            {buyerTin && (
                                                <div>
                                                    <span style={{ color: '#64748B', fontSize: '11.5px' }}>Buyer&apos;s TIN:</span>
                                                    <div style={{ fontWeight: '500', color: '#1E293B' }}>{buyerTin}</div>
                                                </div>
                                            )}
                                            {buyerAddress && (
                                                <div style={{ textAlign: buyerTin ? 'right' : 'left' }}>
                                                    <span style={{ color: '#64748B', fontSize: '11.5px' }}>Business Address:</span>
                                                    <div style={{ fontWeight: '500', color: '#1E293B' }}>{buyerAddress}</div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                                
                                <div style={{ borderTop: '1px dashed #CBD5E1', margin: '12px 0' }}></div>
                                
                                {/* Items Detailed Table */}
                                <div style={{ marginBottom: '14px' }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto', gap: '8px', paddingBottom: '6px', borderBottom: '1px solid #E2E8F0', fontSize: '11px', fontWeight: '700', color: '#64748B', textTransform: 'uppercase' }}>
                                        <span>Item Description</span>
                                        <span style={{ textAlign: 'center', width: '36px' }}>Qty</span>
                                        <span style={{ textAlign: 'right', width: '75px' }}>Unit Price</span>
                                        <span style={{ textAlign: 'right', width: '80px' }}>Total</span>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                                        {(completedTx.items || []).map(item => {
                                            const price = parseFloat(item.price || 0);
                                            const itemTotal = price * item.qty;
                                            const partNo = getLineItemPartNo(item, '');
                                            const tierBadge = item.price_tier === 'po' ? (
                                                <span key={`${item.id}-badge`} style={{ fontSize: '9.5px', backgroundColor: '#FEF2F2', color: '#B91C1C', padding: '1px 5px', borderRadius: '4px', fontWeight: '700', marginLeft: '4px' }}>P.O.</span>
                                            ) : item.price_tier === 'price2' ? (
                                                <span key={`${item.id}-badge`} style={{ fontSize: '9.5px', backgroundColor: '#F5F3FF', color: '#7C3AED', padding: '1px 5px', borderRadius: '4px', fontWeight: '700', marginLeft: '4px' }}>P2</span>
                                            ) : (
                                                <span key={`${item.id}-badge`} style={{ fontSize: '9.5px', backgroundColor: '#EFF6FF', color: '#2563EB', padding: '1px 5px', borderRadius: '4px', fontWeight: '700', marginLeft: '4px' }}>P1</span>
                                            );
                                            return (
                                                <div key={item.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto', gap: '8px', alignItems: 'center', fontSize: '12.5px', color: '#1E293B', padding: '3px 0' }}>
                                                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                        <span style={{ fontWeight: '600', color: '#0F172A' }}>
                                                            {getLineItemName(item)}
                                                            {tierBadge}
                                                        </span>
                                                        {partNo && <span style={{ fontSize: '11px', color: '#64748B' }}>P/N: {partNo}</span>}
                                                    </div>
                                                    <span style={{ color: '#64748B', width: '36px', textAlign: 'center', fontWeight: '600' }}>x{item.qty}</span>
                                                    <span style={{ color: '#475569', width: '75px', textAlign: 'right', fontSize: '12px' }}>₱{price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                    <span style={{ fontWeight: '700', width: '80px', textAlign: 'right', color: '#0F172A' }}>₱{itemTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                                
                                <div style={{ borderTop: '1px dashed #CBD5E1', margin: '12px 0' }}></div>
                                
                                {/* Financial Breakdown */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                                    {discountAmount > 0 && (
                                        <>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748B' }}>
                                                <span>Subtotal</span>
                                                <span style={{ fontWeight: '600', color: '#1E293B' }}>₱{subtotalVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2563EB', fontWeight: '600' }}>
                                                <span>Discount {(() => {
                                                    const rate = Number(completedTx.discount_rate || 0);
                                                    const calculatedRate = subtotalVal > 0 ? Math.round((discountAmount / subtotalVal) * 100) : 0;
                                                    const finalRate = rate > 0 ? rate : calculatedRate;
                                                    if (completedTx.discount_type === 'Senior') return '(Senior 20%)';
                                                    if (completedTx.discount_type === 'PWD') return '(PWD 20%)';
                                                    if (completedTx.discount_type === 'CustomPercent') return `(Custom ${finalRate}%)`;
                                                    if (completedTx.discount_type === 'CustomAmount') return `(Custom ₱${finalRate > 0 ? `, ${finalRate}%` : ''})`;
                                                    if (finalRate > 0) return `(${finalRate}%)`;
                                                    return completedTx.discount_type ? `(${completedTx.discount_type})` : '';
                                                })()}</span>
                                                <span>-₱{discountAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            </div>
                                        </>
                                    )}

                                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748B', fontSize: '11.5px' }}>
                                        <span>VATable Sales</span>
                                        <span>₱{vatableSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748B', fontSize: '11.5px' }}>
                                        <span>VAT Amount ({taxRate}%)</span>
                                        <span>₱{vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748B', fontSize: '11.5px' }}>
                                        <span>VAT-Exempt Sales</span>
                                        <span>₱0.00</span>
                                    </div>

                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: '800', fontSize: '16px', color: completedTx.payment_method === 'P.O. (Pending)' ? '#EF4444' : '#2563EB', borderTop: '1.5px solid #CBD5E1', borderBottom: '1.5px solid #CBD5E1', padding: '6px 0', margin: '4px 0' }}>
                                        <span>Grand Total</span>
                                        <span>₱{totalVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                    </div>
                                </div>

                                {/* Settlement / Payment Method Details */}
                                <div style={{ fontSize: '12px', color: '#64748B', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                        <span>Payment Method:</span>
                                        <span style={{ fontWeight: '700', color: '#1E293B' }}>{completedTx.payment_method?.replace(/\s*\([^)]*\)/g, '').trim()}</span>
                                    </div>
                                    {completedTx.cheque_number && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                            <span>Cheque Number:</span>
                                            <span style={{ fontWeight: '600', color: '#1E293B' }}>{completedTx.cheque_number}</span>
                                        </div>
                                    )}
                                    {['Cash', 'GCash', 'Bank Transfer', 'Bank', 'Cheque'].includes(completedTx.payment_method) && (
                                        <>
                                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                <span>{completedTx.payment_method === 'Cash' ? 'Cash Received:' : `${completedTx.payment_method} Amount Received:`}</span>
                                                <span style={{ fontWeight: '600', color: '#1E293B' }}>₱{parseFloat(completedTx.amount_tendered || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                <span>Change Due:</span>
                                                <span style={{ fontWeight: '700', color: '#15803D' }}>₱{Math.max(0, parseFloat(completedTx.amount_tendered || 0) - totalVal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Action Buttons */}
                        <div style={{ display: 'flex', gap: '12px' }}>
                            <button type="button" className="btn-receipt-close" onClick={handleCloseSuccess} style={{
                                flex: 1, padding: '10px 16px', borderRadius: '8px',
                                border: '1.5px solid #E2E8F0', background: '#FFFFFF',
                                fontSize: '13px', fontWeight: '600', color: '#64748B',
                                cursor: 'pointer', transition: 'all 0.2s'
                            }}>
                                Close
                            </button>
                            <button type="button" className="btn-receipt-print" onClick={handlePrint} style={{
                                flex: 2, padding: '10px 16px', borderRadius: '8px',
                                border: 'none', background: 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)',
                                fontSize: '13px', fontWeight: '700', color: '#FFFFFF',
                                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                gap: '8px', transition: 'all 0.2s', boxShadow: '0 4px 12px rgba(37,99,235,0.25)'
                            }}>
                                <svg viewBox="0 0 24 24" style={{ width: '16px', height: '16px', fill: 'none', stroke: 'white', strokeWidth: '2.5' }}>
                                    <path d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6z"/>
                                </svg>
                                Print Receipt
                            </button>
                        </div>
                    </div>

                </div>
            </div>
        );
    }

    return (
        <div className="modal-overlay" style={{ display: 'flex', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, alignItems: 'center', justifyContent: 'center' }}>
            <div className="modal-card" style={{ maxWidth: '1200px', width: '95%', display: 'flex', flexDirection: 'column', borderRadius: '16px', overflow: 'hidden', background: 'var(--bg-card, #FFFFFF)', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
                {/* Header */}
                <div className="modal-header" style={{ padding: '18px 24px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-secondary, #FAFAFA)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <svg viewBox="0 0 24 24" style={{ width: '24px', height: '24px', fill: 'none', stroke: 'var(--primary)', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                            <circle cx="9" cy="21" r="1"></circle>
                            <circle cx="20" cy="21" r="1"></circle>
                            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
                        </svg>
                        <h3 className="modal-title" style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: 'var(--text-primary)' }}>Order Review & Checkout</h3>
                    </div>
                    <button className="modal-close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', borderRadius: '50%' }}>
                        <svg viewBox="0 0 24 24" style={{ width: '20px', height: '20px', fill: 'none', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round' }}><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>
                </div>
                
                {error && (
                    <div style={{ 
                        margin: '12px 24px 0', 
                        padding: '10px 14px', 
                        background: 'var(--danger-light, #FEF2F2)', 
                        border: '1px solid rgba(239, 68, 68, 0.35)', 
                        borderRadius: '8px', 
                        color: 'var(--danger-hover, #991B1B)', 
                        fontSize: '13px', 
                        fontWeight: '600', 
                        display: 'flex', 
                        alignItems: 'center', 
                        justifyContent: 'space-between' 
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                            <span>{error}</span>
                        </div>
                        <button type="button" onClick={() => setError(null)} style={{ background: 'none', border: 'none', color: 'var(--danger-hover, #991B1B)', cursor: 'pointer', fontWeight: 'bold', fontSize: '14px' }}>✕</button>
                    </div>
                )}
                
                {/* Form Wrapper */}
                <form onSubmit={e => { e.preventDefault(); handleCheckout(); }} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                    {/* Body */}
                    <div className="modal-body" style={{ padding: 0, display: 'grid', gridTemplateColumns: '1.2fr 1fr', minHeight: 0, overflow: 'hidden', height: '76vh' }}>
                    {/* Left Pane: Order Review */}
                    <div style={{ padding: '24px', borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column', overflowY: 'auto', background: 'var(--bg-canvas, #F8FAFC)' }}>
                        <h4 style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 0, marginBottom: '12px' }}>Items in Cart</h4>
                        
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px', overflowY: 'auto', paddingRight: '4px' }}>
                            {cart.map(item => {
                                const isPrice2 = item.priceTier === 'price2';
                                const origPrice = poPricing.unitPriceOf(item);
                                const itemDisc = poPricing.discountOf(item);
                                // P.O. sale and the product has no P.O. price: the cashier types it here.
                                const needsPoPrice = isPo && !hasPoPrice(item.po_price);
                                const poPriceTyped = poPricing.poPrices[item.id] ?? '';
                                const poPriceInvalid = needsPoPrice && !hasPoPrice(poPriceTyped);
                                // Red only after the cashier tried to check out without it; blue (a normal step) before.
                                const poPriceShowError = poPriceInvalid && poAttempted;
                                const origLineTotal = origPrice * item.qty;
                                const lineTotal = Math.max(0, origLineTotal - itemDisc);

                                return (
                                    <div 
                                        key={`${item.id}-${item.priceTier}`} 
                                        style={{ 
                                            display: 'flex', 
                                            flexDirection: 'column', 
                                            gap: '10px', 
                                            padding: '12px 14px', 
                                            background: 'var(--bg-card, #FFFFFF)', 
                                            border: poPriceShowError ? '1.5px solid #EF4444' : ((itemDisc > 0 || poPriceInvalid) ? '1.5px solid #3B82F6' : '1px solid var(--border)'), 
                                            borderRadius: '10px',
                                            boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                                            transition: 'all 0.2s ease'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', flex: 1, minWidth: 0 }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                    <span style={{ fontSize: '13px', fontWeight: '700', color: 'var(--text-primary)', lineHeight: 1.3 }}>
                                                        <FormattedProductName name={item.name} />
                                                    </span>
                                                    {/* Price Tier Badge */}
                                                    {isPo ? (
                                                        <span className="price-badge" style={{ backgroundColor: 'var(--primary-light, #EFF6FF)', color: 'var(--primary-hover, #1D4ED8)', border: '1px solid rgba(59, 130, 246, 0.3)' }}>
                                                            <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: 'currentColor' }}></span>
                                                            P.O. Price
                                                        </span>
                                                    ) : (
                                                        <span className={isPrice2 ? "price-badge price-tier-2" : "price-badge price-tier-1"}>
                                                            <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: 'currentColor' }}></span>
                                                            {isPrice2 ? 'Price 2' : 'Price 1'}
                                                        </span>
                                                    )}
                                                </div>

                                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '500', marginTop: '2px' }}>
                                                    <span style={{ color: 'var(--text-primary)', fontWeight: '700' }}>{item.qty} pcs</span> × {needsPoPrice && poPriceInvalid ? '—' : fmt(origPrice)}
                                                </div>
                                            </div>

                                            <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                                {itemDisc > 0 ? (
                                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                                                        <span style={{ fontSize: '11px', textDecoration: 'line-through', color: 'var(--text-muted, #94A3B8)', fontWeight: '500' }}>{fmt(origLineTotal)}</span>
                                                        <span style={{ fontWeight: '800', fontSize: '14px', color: 'var(--primary-hover, #2563EB)' }}>{fmt(lineTotal)}</span>
                                                    </div>
                                                ) : (
                                                    <div style={{ fontWeight: '800', fontSize: '14px', color: 'var(--text-primary)' }}>
                                                        {fmt(lineTotal)}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* P.O. sale and no saved P.O. price: one clear, labeled box to type it (for this sale only). */}
                                        {needsPoPrice && (
                                            <div style={{
                                                display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap',
                                                padding: '10px 12px', borderRadius: '8px',
                                                background: poPriceShowError ? 'var(--badge-red-bg, #FEF2F2)' : 'var(--detail-panel-bg, #EFF6FF)',
                                                border: poPriceShowError ? '1px solid var(--badge-red-border, rgba(239, 68, 68, 0.35))' : '1px solid var(--detail-panel-border, rgba(59, 130, 246, 0.3))'
                                            }}>
                                                <label htmlFor={`po-price-${item.id}`} style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: '1 1 160px', minWidth: 0, cursor: 'pointer' }}>
                                                    <span style={{ fontSize: '13px', fontWeight: '700', color: poPriceShowError ? 'var(--danger-hover, #991B1B)' : 'var(--primary-hover, #1E3A8A)' }}>Enter P.O. price</span>
                                                    <span style={{ fontSize: '11.5px', color: poPriceShowError ? 'var(--danger, #B91C1C)' : 'var(--text-secondary, #475569)', fontWeight: '500' }}>
                                                        {poPriceShowError ? 'Required: this item has no saved P.O. price.' : 'Price per piece, for this sale only.'}
                                                    </span>
                                                </label>
                                                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                    <span style={{ position: 'absolute', left: '12px', fontSize: '14px', fontWeight: '700', color: 'var(--text-secondary, #475569)', pointerEvents: 'none' }}>₱</span>
                                                    <input
                                                        id={`po-price-${item.id}`}
                                                        type="number"
                                                        min="0.01"
                                                        step="0.01"
                                                        inputMode="decimal"
                                                        placeholder="0.00"
                                                        aria-label={`P.O. price for ${item.name}`}
                                                        value={poPriceTyped}
                                                        onChange={e => poPricing.setPoPrice(item.id, e.target.value)}
                                                        style={{
                                                            width: '150px', height: '40px', fontSize: '15px', fontWeight: '700',
                                                            padding: '0 12px 0 28px', borderRadius: '8px', textAlign: 'right', outline: 'none',
                                                            border: poPriceShowError ? '2px solid #EF4444' : '2px solid #3B82F6',
                                                            backgroundColor: 'var(--bg-card, #FFFFFF)', color: 'var(--text-primary, #0F172A)'
                                                        }}
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        {/* Per-Item Discount Input */}
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingTop: '8px', borderTop: '1px dashed var(--border, #E2E8F0)', flexWrap: 'wrap' }}>
                                            {(() => {
                                                const itemDiscType = item.item_discount_type || 'peso';
                                                const effectiveRate = origLineTotal > 0 && itemDisc > 0 ? ((itemDisc / origLineTotal) * 100) : 0;
                                                const isIntegerRate = Math.abs(effectiveRate - Math.round(effectiveRate)) < 0.001;
                                                const rateStr = effectiveRate > 0 ? `${isIntegerRate ? Math.round(effectiveRate) : effectiveRate.toFixed(2)}%` : '';

                                                return (
                                                    <>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                            <span style={{ fontSize: '11px', fontWeight: '700', color: (orderDiscountType !== 'None') ? 'var(--text-muted, #94A3B8)' : 'var(--text-secondary, #475569)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                🏷️ Item Discount:
                                                            </span>
                                                            {orderDiscountType !== 'None' ? (
                                                                <span style={{ fontSize: '10px', fontWeight: '600', color: 'var(--text-secondary, #64748B)', backgroundColor: 'var(--bg-secondary, #F1F5F9)', padding: '2px 6px', borderRadius: '4px', border: '1px solid var(--border, #E2E8F0)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                                    <span>🔒</span> Disabled (Order Discount Active)
                                                                </span>
                                                            ) : (
                                                                itemDisc > 0 && (
                                                                    <span style={{ fontSize: '10px', fontWeight: '700', color: 'var(--primary-hover, #2563EB)', backgroundColor: 'var(--primary-light, #EFF6FF)', padding: '2px 6px', borderRadius: '4px', border: '1px solid rgba(59, 130, 246, 0.3)' }}>
                                                                        - {fmt(itemDisc)} {rateStr ? `(${rateStr})` : ''} off line
                                                                    </span>
                                                                )
                                                            )}
                                                        </div>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            {/* Dropdown Selector for Discount Type */}
                                                            <select
                                                                value={itemDiscType}
                                                                disabled={orderDiscountType !== 'None'}
                                                                onChange={(e) => {
                                                                    const newType = e.target.value;
                                                                    if (newType === itemDiscType) return;
                                                                    if (newType === 'percent') {
                                                                        const val = (itemDisc > 0 && origLineTotal > 0)
                                                                            ? Math.min(100, Math.round((itemDisc / origLineTotal) * 100))
                                                                            : '';
                                                                        setItemDiscount(item.id, item.priceTier || 'price1', val, 'percent');
                                                                    } else if (newType === 'peso') {
                                                                        const val = itemDisc > 0 ? itemDisc : '';
                                                                        setItemDiscount(item.id, item.priceTier || 'price1', val, 'peso');
                                                                    }
                                                                }}
                                                                style={{
                                                                    minWidth: '82px',
                                                                    width: '82px',
                                                                    height: '30px',
                                                                    borderRadius: '6px',
                                                                    border: (orderDiscountType !== 'None') ? '1px solid var(--border, #E2E8F0)' : (itemDisc > 0 ? '1.5px solid #3B82F6' : '1px solid var(--border-hover, #CBD5E1)'),
                                                                    backgroundColor: (orderDiscountType !== 'None') ? 'var(--bg-secondary, #F1F5F9)' : (itemDisc > 0 ? 'var(--primary-light, #EFF6FF)' : 'var(--bg-card, #FFFFFF)'),
                                                                    color: (orderDiscountType !== 'None') ? 'var(--text-muted, #94A3B8)' : 'var(--text-primary, #1E293B)',
                                                                    fontSize: '11px',
                                                                    fontWeight: '700',
                                                                    padding: '0 22px 0 9px',
                                                                    cursor: (orderDiscountType !== 'None') ? 'not-allowed' : 'pointer',
                                                                    outline: 'none',
                                                                    appearance: 'none',
                                                                    WebkitAppearance: 'none',
                                                                    MozAppearance: 'none',
                                                                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2364748B' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
                                                                    backgroundRepeat: 'no-repeat',
                                                                    backgroundPosition: 'right 7px center',
                                                                    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
                                                                    transition: 'all 0.15s ease'
                                                                }}
                                                                title="Select Discount Type"
                                                            >
                                                                <option value="peso">Peso</option>
                                                                <option value="percent">Percent</option>
                                                            </select>

                                                            {/* Amount Input with Symbol Adornment */}
                                                            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                                {itemDiscType === 'peso' && (
                                                                    <span style={{ 
                                                                        position: 'absolute', 
                                                                        left: '8px', 
                                                                        fontSize: '11px', 
                                                                        fontWeight: '700', 
                                                                        color: (orderDiscountType !== 'None') ? 'var(--text-muted, #CBD5E1)' : 'var(--text-secondary, #64748B)',
                                                                        pointerEvents: 'none'
                                                                    }}>
                                                                        ₱
                                                                    </span>
                                                                )}
                                                                <input 
                                                                    type="number"
                                                                    step={itemDiscType === 'percent' ? "1" : "0.01"}
                                                                    min="0"
                                                                    max={itemDiscType === 'percent' ? "100" : undefined}
                                                                    placeholder={itemDiscType === 'percent' ? "0" : "0.00"}
                                                                    disabled={orderDiscountType !== 'None'}
                                                                    value={(orderDiscountType !== 'None') ? '' : (item.item_discount_val !== undefined ? item.item_discount_val : (item.item_discount || ''))}
                                                                    onChange={e => {
                                                                        let val = e.target.value;
                                                                        if (itemDiscType === 'percent') {
                                                                            val = val.replace(/[^0-9]/g, '');
                                                                            if (val !== '' && parseInt(val, 10) > 100) val = '100';
                                                                        }
                                                                        setItemDiscount(item.id, item.priceTier || 'price1', val, itemDiscType);
                                                                    }}
                                                                    onKeyDown={(e) => {
                                                                        if (itemDiscType === 'percent' && ['.', ',', 'e', 'E', '+', '-'].includes(e.key)) {
                                                                            e.preventDefault();
                                                                        }
                                                                    }}
                                                                    title={(orderDiscountType !== 'None') ? "Item discounts are disabled when an order-wide discount is applied." : ""}
                                                                    style={{ 
                                                                        width: itemDiscType === 'percent' ? '65px' : '85px', 
                                                                        height: '30px', 
                                                                        fontSize: '11px', 
                                                                        padding: itemDiscType === 'peso' ? '0 8px 0 20px' : '0 20px 0 8px', 
                                                                        borderRadius: '6px', 
                                                                        border: (orderDiscountType !== 'None') ? '1px solid var(--border, #E2E8F0)' : (itemDisc > 0 ? '1.5px solid #3B82F6' : '1px solid var(--border-hover, #CBD5E1)'), 
                                                                        textAlign: 'right', 
                                                                        fontWeight: '700', 
                                                                        color: (orderDiscountType !== 'None') ? 'var(--text-muted, #94A3B8)' : 'var(--text-primary, #0F172A)', 
                                                                        backgroundColor: (orderDiscountType !== 'None') ? 'var(--bg-secondary, #F1F5F9)' : (itemDisc > 0 ? 'var(--primary-light, #EFF6FF)' : 'var(--bg-card, #FFFFFF)'),
                                                                        boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
                                                                        outline: 'none',
                                                                        cursor: (orderDiscountType !== 'None') ? 'not-allowed' : 'text',
                                                                        transition: 'all 0.15s ease'
                                                                    }}
                                                                />
                                                                {itemDiscType === 'percent' && (
                                                                    <span style={{ 
                                                                        position: 'absolute', 
                                                                        right: '8px', 
                                                                        fontSize: '11px', 
                                                                        fontWeight: '700', 
                                                                        color: (orderDiscountType !== 'None') ? 'var(--text-muted, #CBD5E1)' : 'var(--text-secondary, #64748B)',
                                                                        pointerEvents: 'none'
                                                                    }}>
                                                                        %
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {/* Clear Button */}
                                                            {orderDiscountType === 'None' && itemDisc > 0 && (
                                                                <button 
                                                                    type="button" 
                                                                    onClick={() => setItemDiscount(item.id, item.priceTier || 'price1', 0, itemDiscType)} 
                                                                    style={{ 
                                                                        height: '30px',
                                                                        padding: '0 8px',
                                                                        borderRadius: '6px',
                                                                        background: 'var(--danger-light, #FEF2F2)', 
                                                                        border: '1px solid rgba(239, 68, 68, 0.35)', 
                                                                        color: 'var(--danger, #EF4444)', 
                                                                        fontSize: '10px', 
                                                                        fontWeight: '700', 
                                                                        cursor: 'pointer', 
                                                                        display: 'inline-flex',
                                                                        alignItems: 'center',
                                                                        gap: '2px',
                                                                        transition: 'all 0.15s ease'
                                                                    }}
                                                                    title="Remove item discount"
                                                                    onMouseEnter={e => e.currentTarget.style.opacity = '0.85'}
                                                                    onMouseLeave={e => e.currentTarget.style.opacity = '1'}
                                                                >
                                                                    ✕ Clear
                                                                </button>
                                                            )}
                                                        </div>
                                                    </>
                                                );
                                            })()}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        
                        {/* Totals Summary */}
                        <div style={{ background: 'var(--bg-card, #FFFFFF)', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', flexShrink: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-secondary)' }}>
                                <span>Subtotal</span>
                                <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{fmt(cartTotals.rawSubtotal || cartTotals.subtotal)}</span>
                            </div>
                            
                            {(cartTotals.itemDiscountsTotal || 0) > 0 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--accent-blue-text, #2563EB)' }}>
                                    <span>Item Discounts</span>
                                    <span style={{ fontWeight: '700' }}>-{fmt(cartTotals.itemDiscountsTotal)}</span>
                                </div>
                            )}

                            {(cartTotals.orderDiscountAmount || 0) > 0 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--accent-green-text, #16A34A)' }}>
                                    <span>Order Discount {(() => {
                                        if (orderDiscountType === 'CustomPercent') return `(${cartTotals.discountRate}%)`;
                                        if (orderDiscountType === 'CustomAmount') return `(Custom ₱${orderDiscountVal ? `, ${cartTotals.discountRate}%` : ''})`;
                                        if (orderDiscountType === 'Senior') return '(Senior 20%)';
                                        if (orderDiscountType === 'PWD') return '(PWD 20%)';
                                        return `(${orderDiscountType})`;
                                    })()}</span>
                                    <span style={{ fontWeight: '700' }}>-{fmt(cartTotals.orderDiscountAmount)}</span>
                                </div>
                            )}

                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                                <span>Tax (12%)</span>
                                <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{fmt(cartTotals.tax)}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16px', fontWeight: '700', color: '#FFFFFF', background: paymentMethod === 'P.O. (Pending)' ? 'var(--danger, #EF4444)' : 'var(--primary)', padding: '10px 14px', borderRadius: '8px', marginTop: '4px', alignItems: 'center' }}>
                                <span>Grand Total</span>
                                <span style={{ color: '#FFFFFF' }}>{fmt(cartTotals.total)}</span>
                            </div>
                        </div>
                    </div>
                    
                    {/* Right Pane: Checkout Configuration */}
                    <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto', background: 'var(--bg-card, #FFFFFF)' }}>
                        <h4 style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 0, marginBottom: '2px' }}>Payment & Invoice Details</h4>
                        
                        {/* Document & Invoice Number Info */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label" style={{ fontSize: '10px', marginBottom: '4px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>Doc Type</label>
                                <IOSSelect value={docType} onChange={e => handleDocTypeChange(e.target.value)} options={docTypeOptions} />
                            </div>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label" style={{ fontSize: '10px', marginBottom: '4px', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>
                                    {docType === 'D.R.' ? 'Delivery Receipt No.' : docType === 'C.R.' ? 'Collection Receipt No.' : 'Sales Invoice No.'} {siNumberingMode === 'manual' ? (
                                        <span style={{ color: 'var(--danger, #EF4444)' }}>*</span>
                                    ) : (
                                        <span style={{ color: '#10B981', fontSize: '10px', fontWeight: 600 }}> (Auto)</span>
                                    )}
                                </label>
                                <input 
                                    type="text" 
                                    className="form-control form-control-sm" 
                                    placeholder={siNumberingMode === 'auto' ? '000001 (Auto)' : (docType === 'D.R.' ? 'e.g. DR-00120' : docType === 'C.R.' ? 'e.g. CR-00340' : 'e.g. 004501')} 
                                    style={{ 
                                        fontSize: '13px', 
                                        fontWeight: '700', 
                                        letterSpacing: '0.5px',
                                        border: siNumberingMode === 'auto' && siNo ? '1.5px solid #10B981' : '1px solid var(--border)',
                                        backgroundColor: siNumberingMode === 'auto' ? 'var(--success-light, #F0FDF4)' : 'var(--bg-card, #FFFFFF)',
                                        color: siNumberingMode === 'auto' ? 'var(--success-hover, #047857)' : 'var(--text-primary)',
                                        cursor: siNumberingMode === 'auto' ? 'not-allowed' : 'text'
                                    }} 
                                    value={siNo} 
                                    onChange={e => setSiNo(e.target.value)} 
                                    readOnly={siNumberingMode === 'auto'}
                                    required={siNumberingMode === 'manual'} 
                                    autoFocus={siNumberingMode === 'manual'} 
                                />
                            </div>
                        </div>
                        
                        {/* Payment Info */}
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label" style={{ fontSize: '10px', marginBottom: '4px', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase' }}>Payment Method</label>
                            <IOSSelect value={paymentMethod} onChange={e => choosePaymentMethod(e.target.value)} options={paymentMethodOptions} />
                        </div>

                        {isPo && (
                            <div style={{ background: 'var(--detail-panel-bg, #EFF6FF)', border: '1px solid var(--detail-panel-border, rgba(59, 130, 246, 0.3))', borderRadius: '8px', padding: '10px 12px', fontSize: '12px', color: 'var(--text-secondary, #475569)', lineHeight: 1.45, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontWeight: '700', color: 'var(--primary-hover, #1E3A8A)', marginBottom: '2px' }}>P.O. prices are used for this sale</div>
                                    {poPricing.poPriceMissing.length > 0 ? (
                                        <span>
                                            {poPricing.poPriceMissing.length} {poPricing.poPriceMissing.length === 1 ? 'item needs' : 'items need'} a P.O. price.
                                        </span>
                                    ) : (
                                        <span>All P.O. prices are set. The customer pays later.</span>
                                    )}
                                </div>
                                {poPricing.poPriceMissing.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={focusFirstPoPrice}
                                        style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: '#2563EB', color: '#FFFFFF', fontSize: '12px', fontWeight: '700', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                    >
                                        Enter P.O. price
                                    </button>
                                )}
                            </div>
                        )}

                        {paymentMethod === 'Cheque' && (
                            <div style={{ background: 'var(--bg-secondary, #F8FAFC)', border: '1px solid var(--border)', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label" style={{ fontSize: '9px', marginBottom: '4px', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>Cheque Number <span style={{ color: 'var(--danger, #EF4444)' }}>*</span></label>
                                    <input type="text" className="form-control form-control-sm" placeholder="e.g. CHK-987654" style={{ fontSize: '13px', fontWeight: '700' }} value={chequeNumber} onChange={e => setChequeNumber(e.target.value)} required autoFocus />
                                </div>
                            </div>
                        )}

                        {['Cash', 'GCash', 'Bank Transfer', 'Cheque'].includes(paymentMethod) && (
                            <div style={{ background: 'var(--bg-secondary, #F8FAFC)', border: '1px solid var(--border)', borderRadius: '8px', padding: '12px' }}>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                        <label className="form-label" style={{ fontSize: '9px', marginBottom: '4px', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>
                                            {paymentMethod === 'Cash' ? 'Cash Received *' : paymentMethod === 'Cheque' ? 'Cheque / Cash Received *' : `${paymentMethod} Amount Received *`}
                                        </label>
                                        <input 
                                            type="number" 
                                            className="form-control form-control-sm" 
                                            placeholder="₱0.00" 
                                            style={{ fontSize: '13px', fontWeight: '700', textAlign: 'right' }} 
                                            value={amountTendered} 
                                            onChange={e => setAmountTendered(e.target.value)} 
                                            onKeyDown={(e) => {
                                                if (!/^[0-9.]$/.test(e.key) && !['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter'].includes(e.key) && !e.ctrlKey && !e.metaKey) {
                                                    e.preventDefault();
                                                }
                                            }}
                                        />
                                    </div>
                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                        <label className="form-label" style={{ fontSize: '9px', marginBottom: '4px', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>Change Due</label>
                                        <input type="text" className="form-control form-control-sm" placeholder="₱0.00" readOnly style={{ fontSize: '13px', fontWeight: '700', textAlign: 'right', color: changeDueColor, backgroundColor: changeDueBg }} value={fmt(changeDue)} />
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Whole-Sale / Order Discount Controls */}
                        <div style={{ background: 'var(--bg-secondary, #F8FAFC)', border: '1px solid var(--border)', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ fontSize: '10px', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Order Discount (Whole Sale)</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                {['None', 'CustomAmount', 'CustomPercent'].map(t => (
                                    <button 
                                        type="button"
                                        key={t}
                                        onClick={() => setOrderDiscountType(t)}
                                        style={{
                                            padding: '4px 10px',
                                            borderRadius: '6px',
                                            fontSize: '11px',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            border: orderDiscountType === t ? '1px solid var(--primary, #2563EB)' : '1px solid var(--border-hover, #CBD5E1)',
                                            background: orderDiscountType === t ? 'var(--primary-light, #EFF6FF)' : 'var(--bg-card, #FFFFFF)',
                                            color: orderDiscountType === t ? 'var(--primary-hover, #2563EB)' : 'var(--text-secondary, #475569)'
                                        }}
                                    >
                                        {t === 'None' && 'None'}
                                        {t === 'CustomAmount' && 'Custom ₱'}
                                        {t === 'CustomPercent' && 'Custom %'}
                                    </button>
                                ))}
                            </div>

                            {(orderDiscountType === 'CustomAmount' || orderDiscountType === 'CustomPercent') && (
                                <div style={{ marginTop: '4px' }}>
                                    <input 
                                        type="number"
                                        step={orderDiscountType === 'CustomPercent' ? "1" : "0.01"}
                                        min="0"
                                        max={orderDiscountType === 'CustomPercent' ? "100" : undefined}
                                        className="form-control form-control-sm"
                                        placeholder={orderDiscountType === 'CustomAmount' ? '0.00' : '0'}
                                        value={orderDiscountVal}
                                        onChange={e => {
                                            let val = e.target.value;
                                            if (orderDiscountType === 'CustomPercent') {
                                                val = val.replace(/[^0-9]/g, '');
                                                if (val !== '' && parseInt(val, 10) > 100) val = '100';
                                            }
                                            setOrderDiscountVal(val);
                                        }}
                                        onKeyDown={(e) => {
                                            if (orderDiscountType === 'CustomPercent' && ['.', ',', 'e', 'E', '+', '-'].includes(e.key)) {
                                                e.preventDefault();
                                                return;
                                            }
                                            if (!/^[0-9.]$/.test(e.key) && !['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter'].includes(e.key) && !e.ctrlKey && !e.metaKey) {
                                                e.preventDefault();
                                            }
                                        }}
                                        style={{ fontSize: '12px', fontWeight: '700' }}
                                    />
                                    <span style={{ fontSize: '10px', color: 'var(--text-muted, #94A3B8)', fontWeight: '500', marginTop: '4px', display: 'block' }}>
                                        {orderDiscountType === 'CustomAmount' 
                                            ? 'Enter discount amount in pesos (₱)' 
                                            : 'Enter whole number percentage (e.g. 5, 10, 15%) — decimals like .05 are not accepted'}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                
                {/* Footer */}
                <div className="modal-footer" style={{ padding: '14px 24px', borderTop: '1px solid var(--border)', backgroundColor: 'var(--bg-secondary, #FAFAFA)', display: 'flex', justifyContent: 'flex-end', gap: '12px', alignItems: 'center', flexShrink: 0 }}>
                    <p style={{ fontSize: '10px', color: 'var(--text-muted)', margin: 0, marginRight: 'auto' }}>Drawer: Admin holds physical drawer. Match transaction details with cash.</p>
                    <button id="submitCheckoutBtn" type="submit" className="btn btn-success" disabled={isProcessing} style={{ padding: '8px 20px', fontSize: '13px', fontWeight: '700', borderRadius: '8px', background: isProcessing ? '#94A3B8' : 'linear-gradient(135deg, #10B981 0%, #059669 100%)', border: 'none', boxShadow: isProcessing ? 'none' : '0 4px 12px rgba(16,185,129,0.2)', cursor: isProcessing ? 'not-allowed' : 'pointer' }}>
                        {isProcessing ? 'Processing...' : 'Complete Checkout'}
                    </button>
                </div>
                </form>
            </div>
        </div>
    );
}
