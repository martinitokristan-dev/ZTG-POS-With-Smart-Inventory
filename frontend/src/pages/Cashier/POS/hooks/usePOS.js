import { useState } from 'react';
import { useInventory } from '../../../../contexts/InventoryContext';
import { useProducts } from '../../../../contexts/ProductContext';
import { invalidateCachePage } from '../../../../shared/hooks/usePaginatedCache';
import { resetCustomerCache } from '../../../../shared/hooks/useCustomerCache';
import { resetDashboardCache } from '../../../../shared/hooks/useDashboardCache';
import { resetReportsCache } from '../../../../shared/hooks/useReportsCache';
import api from '../../../../shared/api';
import { usePOSProducts } from './usePOSProducts';
import { usePOSCustomer } from './usePOSCustomer';
import { usePOSCart } from './usePOSCart';
import { hasPoPrice } from '../../../../shared/utils/price';

const fmt = (n) => `₱${Number(n || 0).toLocaleString('en-US')}`;

export default function usePOS() {
    const { refetch: refreshProducts } = useProducts();
    const { refetch: refetchInventory } = useInventory();

    const productsHook = usePOSProducts();
    const customerHook = usePOSCustomer();
    const cartHook = usePOSCart();

    const [showCheckoutModal, setShowCheckoutModal] = useState(false);

    const processCheckout = async (payload) => {
        try {
            // Map cart items for backend CheckoutRequest validator
            // P.O. sale: every line uses the P.O. price; a product without one sends the typed price.
            const mappedCart = cartHook.cart.map(item => ({
                product_id: item.id,
                qty: item.qty,
                price_tier: cartHook.poMode ? 'po' : (item.priceTier || 'price1'),
                ...(cartHook.poMode && !hasPoPrice(item.po_price)
                    ? { po_price: parseFloat(cartHook.poPrices[item.id]) || null }
                    : {}),
                item_discount: cartHook.discountOf(item)
            }));

            const paymentObj = payload.payment || payload;
            const rawMethod = paymentObj.method || payload.method || 'Cash';
            const paymentMethodStr = rawMethod === 'Bank Transfer' ? 'Bank' : rawMethod;
            const docTypeStr = payload.doc_type || payload.docType || 'S.I.';
            const amountTenderedVal = paymentObj.amount_tendered ?? payload.amount_tendered ?? null;

            const trimmedTin = (payload.customerTin ?? customerHook.customerTin ?? '').trim();
            const trimmedAddress = (payload.customerAddress ?? customerHook.customerAddress ?? '').trim();

            const res = await api.post('/pos/checkout', {
                cart: mappedCart,
                customer_name: (payload.customerName || customerHook.selectedCustomer?.name || customerHook.newCustomerName || 'Walk-in').trim() || 'Walk-in',
                customer_phone: customerHook.customerPhone || null,
                customer_tin: trimmedTin || null,
                customer_address: trimmedAddress || null,
                checker_id: customerHook.selectedChecker ? customerHook.selectedChecker : null,
                si_no: payload.si_no || payload.siNo || null,
                payment_method: paymentMethodStr,
                cheque_number: paymentObj.cheque_number || payload.cheque_number || null,
                doc_type: docTypeStr,
                amount_tendered: amountTenderedVal,
                discount_amount: cartHook.cartTotals.orderDiscountAmount,
                discount_type: cartHook.orderDiscountType !== 'None' ? cartHook.orderDiscountType : null,
                discount_rate: cartHook.cartTotals.discountRate
            });

            if (res.status === 201 || res.status === 200) {
                // Invalidate sales, history, daily-sales, dashboard, and customer caches to force instant data refresh
                invalidateCachePage('/customer-log');
                invalidateCachePage('sales', 1);
                invalidateCachePage('history', 1);
                invalidateCachePage('daily-sales', 1);
                resetDashboardCache();
                resetReportsCache();

                // Reset customer cache if a new customer was registered or TIN/address details were updated
                const registeredNewCustomer = !customerHook.selectedCustomer && customerHook.newCustomerName.trim() !== '';
                if (registeredNewCustomer || trimmedTin || trimmedAddress) { resetCustomerCache(); }

                resetDashboardCache();
                resetReportsCache();
                if (typeof refreshProducts === 'function') refreshProducts();
                if (typeof refetchInventory === 'function') refetchInventory();
                cartHook.clearCart();
                customerHook.setSelectedCustomer(null);
                customerHook.setNewCustomerName('');
                customerHook.setCustomerPhone('');
                customerHook.setCustomerTin('');
                customerHook.setCustomerAddress('');
                customerHook.setExistingCustomerSearch('');
                customerHook.setSelectedChecker('');

                const serverTx = res.data.transaction;
                const buyerTin = serverTx?.customer_tin || serverTx?.customer?.tin || trimmedTin || null;
                const buyerAddress = serverTx?.customer_address || serverTx?.customer?.address || trimmedAddress || null;
                const enrichedTx = serverTx
                    ? {
                        ...serverTx,
                        customer_tin: buyerTin,
                        customer_address: buyerAddress,
                        customer: serverTx.customer
                            ? {
                                ...serverTx.customer,
                                tin: serverTx.customer.tin || buyerTin,
                                address: serverTx.customer.address || buyerAddress,
                            }
                            : serverTx.customer,
                    }
                    : serverTx;

                return { success: true, transaction: enrichedTx };
            }
        } catch (err) {
            // err.message is already plain language (shared/api.js interceptor).
            return { success: false, error: err.response?.data?.message || err.message };
        }
    };

    return {
        // Products
        products: productsHook.products,
        loadingProducts: productsHook.loadingProducts,
        searchLoading: productsHook.searchLoading,
        categories: productsHook.categories,
        searchQuery: productsHook.searchQuery,
        setSearchQuery: productsHook.setSearchQuery,
        categoryFilter: productsHook.categoryFilter,
        setCategoryFilter: productsHook.setCategoryFilter,

        // Cart
        cart: cartHook.cart,
        addToCart: cartHook.addToCart,
        updateCartQty: cartHook.updateCartQty,
        setCartItemQty: cartHook.setCartItemQty,
        removeFromCart: cartHook.removeFromCart,
        updateCartItemPriceTier: cartHook.updateCartItemPriceTier,
        setItemDiscount: cartHook.setItemDiscount,
        clearCart: cartHook.clearCart,
        cartTotals: cartHook.cartTotals,
        poMode: cartHook.poMode,
        setPoMode: cartHook.setPoMode,
        poPrices: cartHook.poPrices,
        setPoPrice: cartHook.setPoPrice,
        poPriceMissing: cartHook.poPriceMissing,
        unitPriceOf: cartHook.unitPriceOf,
        discountOf: cartHook.discountOf,
        orderDiscountType: cartHook.orderDiscountType,
        setOrderDiscountType: cartHook.setOrderDiscountType,
        isOrderDiscountActive: cartHook.isOrderDiscountActive,
        orderDiscountVal: cartHook.orderDiscountVal,
        setOrderDiscountVal: cartHook.setOrderDiscountVal,
        posError: cartHook.posError,
        setPosError: cartHook.setPosError,

        // Customer & Checkers
        existingCustomerSearch: customerHook.existingCustomerSearch,
        setExistingCustomerSearch: customerHook.setExistingCustomerSearch,
        selectedCustomer: customerHook.selectedCustomer,
        setSelectedCustomer: customerHook.setSelectedCustomer,
        newCustomerName: customerHook.newCustomerName,
        setNewCustomerName: customerHook.setNewCustomerName,
        customerPhone: customerHook.customerPhone,
        setCustomerPhone: customerHook.setCustomerPhone,
        customerTin: customerHook.customerTin,
        setCustomerTin: customerHook.setCustomerTin,
        customerAddress: customerHook.customerAddress,
        setCustomerAddress: customerHook.setCustomerAddress,
        customersList: customerHook.customersList,
        checkers: customerHook.checkers,
        selectedChecker: customerHook.selectedChecker,
        setSelectedChecker: customerHook.setSelectedChecker,

        // Modal & Checkout
        showCheckoutModal,
        setShowCheckoutModal,
        processCheckout,
        fmt,
    };
}
