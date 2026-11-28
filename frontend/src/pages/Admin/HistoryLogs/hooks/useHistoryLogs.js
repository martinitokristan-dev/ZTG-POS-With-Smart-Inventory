import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import api from '../../../../shared/api';
import { getAuthToken, getAuthUser } from '../../../../shared/auth';
import { showToast } from '../../../../utils/toast';
import usePaginatedCache, { invalidateCachePage } from '../../../../shared/hooks/usePaginatedCache';
import echo, { canSubscribeChannel } from '../../../../lib/echo';
import { resetDashboardCache } from '../../../../shared/hooks/useDashboardCache';
import { resetReportsCache } from '../../../../shared/hooks/useReportsCache';
import useFindAndHighlight from '../../../../shared/hooks/useFindAndHighlight';

const transactionRowSelector = (id) => `[data-transaction-id="${id}"]`;

const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const fmt = (n) => `₱${Number(n || 0).toLocaleString('en-US')}`;

export default function useHistoryLogs() {
    // Filtering
    const [activeTab, setActiveTab] = useState('All'); // All, Refund, Return, Void, Pending
    const [searchQuery, setSearchQuery] = useState('');
    const [paymentFilter, setPaymentFilter] = useState('All');
    
    // Modal states
    const [showRefundModal, setShowRefundModal] = useState(false);
    const [selectedTxForRefund, setSelectedTxForRefund] = useState(null);

    const [showVoidModal, setShowVoidModal] = useState(false);
    const [selectedTxForVoid, setSelectedTxForVoid] = useState(null);

    const [showViewModal, setShowViewModal] = useState(false);
    const [selectedTxForView, setSelectedTxForView] = useState(null);

    const [showPayModal, setShowPayModal] = useState(false);
    const [selectedTxForPay, setSelectedTxForPay] = useState(null);

    // Map UI states to backend API query params
    const statusParam = activeTab === 'All' ? '' : activeTab;
    const paymentParam = paymentFilter === 'All' ? '' : paymentFilter;
    const searchParam  = searchQuery.trim();

    const queryParams = useMemo(() => ({
        status:         statusParam,
        payment_method: paymentParam,
        search:         searchParam,
    }), [statusParam, paymentParam, searchParam]);

    const { data: transactions, loading, page, setPage, pagination, refetch } = usePaginatedCache('history', '/transactions', queryParams);

    // Notification "View" buttons open ?highlight={transaction id}: jump to its page and highlight it.
    const locateTransaction = useCallback(async (id, { unfiltered }) => {
        const res = await api.get(`/transactions/${id}/find-page`, { params: unfiltered ? {} : queryParams });
        return res.data;
    }, [queryParams]);

    const clearFilters = useCallback(() => {
        setActiveTab('All');
        setSearchQuery('');
        setPaymentFilter('All');
    }, []);

    const transactionIds = useMemo(() => transactions.map(t => t.id), [transactions]);

    const { highlightedId } = useFindAndHighlight({
        locate: locateTransaction,
        page,
        setPage,
        loadedPage: pagination?.current_page,
        rowIds: transactionIds,
        loading,
        rowSelector: transactionRowSelector,
        clearFilters,
        refetch,
        label: 'transaction',
    });

    const pageRef = useRef(page);
    pageRef.current = page;
    const refetchRef = useRef(refetch);
    refetchRef.current = refetch;

    useEffect(() => {
        const token = getAuthToken();
        const user = getAuthUser();
        let channel = null;

        const handleTransactionEvent = () => {
            invalidateCachePage('history', pageRef.current);
            refetchRef.current();
        };

        if (token && user && canSubscribeChannel(user, 'transactions')) {
            channel = echo.private('transactions')
                .listen('.TransactionCreated', handleTransactionEvent)
                .listen('.TransactionUpdated', handleTransactionEvent);
        }

        return () => {
            if (channel) {
                channel.stopListening('.TransactionCreated', handleTransactionEvent);
                channel.stopListening('.TransactionUpdated', handleTransactionEvent);
                echo.leaveChannel('private-transactions');
            }
        };
    }, []);

    const loadHistory = () => {
        invalidateCachePage('history', page);
        invalidateCachePage('sales', page);
        invalidateCachePage('daily-sales', 1);
        resetDashboardCache();
        resetReportsCache();
    };

    // Derived filtered list (No longer filtered client-side, using paginated results directly)
    let filteredList = transactions;

    // Modal handlers
    const handleOpenRefund = (tx) => {
        setSelectedTxForRefund(tx);
        setShowRefundModal(true);
    };

    const handleCloseRefund = () => {
        setSelectedTxForRefund(null);
        setShowRefundModal(false);
    };

    const handleSubmitRefund = async (payload) => {
        try {
            const targetTxId = payload.transaction_id || selectedTxForRefund?.id;
            await api.post(`/transactions/${targetTxId}/${payload.type.toLowerCase()}`, payload);
            resetDashboardCache();
            resetReportsCache();
            handleCloseRefund();
            loadHistory();
        } catch (err) {
            console.error("Refund failed:", err);
            throw err;
        }
    };

    const handleOpenVoid = (tx) => {
        setSelectedTxForVoid(tx);
        setShowVoidModal(true);
    };

    const handleCloseVoid = () => {
        setSelectedTxForVoid(null);
        setShowVoidModal(false);
    };

    const handleOpenView = (tx) => {
        setSelectedTxForView(tx);
        setShowViewModal(true);
    };

    const handleCloseView = () => {
        setSelectedTxForView(null);
        setShowViewModal(false);
    };

    const handleVoid = async (arg1, arg2) => {
        const txId = (typeof arg1 === 'object' && arg1 !== null) ? (arg1.transaction_id || selectedTxForVoid?.id) : arg1;
        const payload = (typeof arg1 === 'object' && arg1 !== null) ? arg1 : arg2;
        try {
            const res = await api.post(`/transactions/${txId}/void`, payload);
            resetDashboardCache();
            resetReportsCache();
            handleCloseVoid();
            loadHistory();
            showToast(res.data?.message || 'Transaction voided successfully.', 'success');
        } catch (err) {
            // The modal shows the error inline.
            throw err;
        }
    };

    const handleOpenPay = (tx) => {
        setSelectedTxForPay(tx);
        setShowPayModal(true);
    };

    const handleClosePay = () => {
        setSelectedTxForPay(null);
        setShowPayModal(false);
    };

    const handlePaySubmit = async (txId, payload) => {
        try {
            await api.post(`/transactions/${txId}/pay`, payload);
            showToast('Pending Order payment successful!', 'success');
            handleClosePay();
            loadHistory();
        } catch (err) {
            showToast("Payment failed: " + (err.response?.data?.message || err.message), 'error');
            throw err;
        }
    };

    const handleSearchTransaction = async (siNo) => {
        if (!siNo) return null;
        // Search locally first
        const found = transactions.find(t => 
            (t.si_no && t.si_no.toLowerCase() === siNo.toLowerCase()) || 
            (t.receipt_number && t.receipt_number.toLowerCase() === siNo.toLowerCase()) ||
            (t.or_no && t.or_no.toLowerCase() === siNo.toLowerCase())
        );
        if (found) {
            setSelectedTxForRefund(found);
            return found;
        }
        return null;
    };

    return {
        loading,
        transactions: filteredList,
        page,
        setPage,
        pagination,
        activeTab,
        setActiveTab,
        searchQuery,
        setSearchQuery,
        paymentFilter,
        setPaymentFilter,
        showRefundModal,
        selectedTxForRefund,
        handleOpenRefund,
        handleCloseRefund,
        handleSubmitRefund,
        handleSearchTransaction,
        showVoidModal,
        selectedTxForVoid,
        handleOpenVoid,
        handleCloseVoid,
        handleVoid,
        showViewModal,
        selectedTxForView,
        handleOpenView,
        handleCloseView,
        showPayModal,
        selectedTxForPay,
        handleOpenPay,
        handleClosePay,
        handlePaySubmit,
        fmt,
        fmtDate,
        highlightedId
    };
}
