import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import api from '../shared/api';
import echo, { canSubscribeChannel, hasModuleViewPermission } from '../lib/echo';
import { getAuthToken, getAuthUser } from '../shared/auth';
import { INVENTORY_POLL_INTERVAL_MS, REALTIME_DEBOUNCE_POLL_MS, INVENTORY_FRESH_MS } from '../config/constants';

const InventoryContext = createContext();

export const useInventory = () => useContext(InventoryContext);

const normalizeRole = (user) => (
    typeof user?.role === 'object' ? (user.role.value || user.role.name || '') : (user?.role || '')
);

/** Mirrors GET /api/inventory middleware (`permission:inventory,can_view`). */
const canLoadInventory = (user) => {
    if (!user) return false;
    const role = normalizeRole(user).toLowerCase();
    if (role === 'admin' || role === 'administrator') return true;
    return hasModuleViewPermission(user, 'inventory');
};

const readInventoryAuthKey = () => {
    const token = getAuthToken();
    const user = getAuthUser();
    if (!token || !user) return 'anon';
    return `${token}:${user.id ?? ''}:${normalizeRole(user)}:${canLoadInventory(user) ? 1 : 0}:${canSubscribeChannel(user, 'inventory') ? 1 : 0}:${canSubscribeChannel(user, 'products') ? 1 : 0}`;
};

export const InventoryProvider = ({ children }) => {
    const [inventoryData, setInventoryData] = useState({ summary: {}, products: [] });
    const [authKey, setAuthKey] = useState(readInventoryAuthKey);
    
    // Tracks { [id]: { time: number, action: 'update', newStock: number } }
    const optimisticTimestamps = useRef({});
    const pollTimer = useRef(null);
    const inFlight = useRef(null);       // The request currently running, shared by all callers
    const rerunAfter = useRef(false);    // A forced refresh arrived while a request was running
    const lastFetchedAt = useRef(0);     // When the last successful load finished

    const loadInventory = useCallback(async () => {
        const token = getAuthToken();
        const user = getAuthUser();
        if (!token || !user) return;

        try {
            if (!canLoadInventory(user)) {
                return; // Silence 403/Forbidden console error for roles without inventory/dashboard access
            }
            
            const fetchStart = Date.now();
            // view=stock: only the fields this app-wide list needs (counts and stock alerts).
            const res = await api.get('/inventory', { params: { view: 'stock' } });
            const data = res.data || { summary: {}, products: [] };
            lastFetchedAt.current = Date.now();
            
            setInventoryData(prev => {
                const newProductsMap = new Map(data.products.map(p => [p.id, p]));
                
                // Keep local optimistic stock state if it's newer
                (prev.products || []).forEach(existing => {
                    const opt = optimisticTimestamps.current[existing.id];
                    if (opt && opt.time > fetchStart) {
                        const newP = newProductsMap.get(existing.id);
                        if (newP) {
                            newProductsMap.set(existing.id, { ...newP, stock: opt.newStock });
                        } else {
                            newProductsMap.set(existing.id, { ...existing, stock: opt.newStock });
                        }
                    }
                });

                return {
                    summary: data.summary,
                    products: Array.from(newProductsMap.values())
                };
            });
        } catch (err) {
            if (err.response?.status !== 401 && err.response?.status !== 403) {
                console.error("Failed to load inventory:", err);
            }
        }
    }, []);

    /** Start a load, or join the one already running so the same data is never downloaded twice at once. */
    const runLoad = useCallback(() => {
        if (!inFlight.current) {
            inFlight.current = loadInventory().finally(() => {
                inFlight.current = null;
                if (rerunAfter.current) {
                    // Data may have changed after the running request started (e.g. a sale just completed).
                    rerunAfter.current = false;
                    runLoad();
                }
            });
        }
        return inFlight.current;
    }, [loadInventory]);

    /**
     * Forced refresh (used after sales, imports and polls).
     * If a load is already running, a fresh load is queued to start right after it, so the
     * data always ends up newer than this call. The returned promise settles when the load
     * that is running now finishes; the queued reload follows on its own.
     */
    const fetchInventory = useCallback(() => {
        if (inFlight.current) {
            rerunAfter.current = true;
            return inFlight.current;
        }
        return runLoad();
    }, [runLoad]);

    /** Refresh only when the data is older than maxAgeMs; otherwise reuse it (or join a running load). */
    const refreshIfStale = useCallback((maxAgeMs = INVENTORY_FRESH_MS) => {
        if (inFlight.current) return inFlight.current;
        if (Date.now() - lastFetchedAt.current < maxAgeMs) return Promise.resolve();
        return runLoad();
    }, [runLoad]);

    const schedulePoll = useCallback((delay = INVENTORY_POLL_INTERVAL_MS) => { // 5 minutes fallback
        if (pollTimer.current) clearTimeout(pollTimer.current);
        if (!getAuthToken() || !canLoadInventory(getAuthUser())) return;
        pollTimer.current = setTimeout(() => {
            if (!getAuthToken() || !canLoadInventory(getAuthUser())) return;
            fetchInventory().finally(() => {
                if (getAuthToken() && canLoadInventory(getAuthUser())) schedulePoll();
            });
        }, delay);
    }, [fetchInventory]);

    useEffect(() => {
        const syncAuth = () => setAuthKey(readInventoryAuthKey());
        window.addEventListener('auth_user_updated', syncAuth);
        window.addEventListener('storage', syncAuth);
        return () => {
            window.removeEventListener('auth_user_updated', syncAuth);
            window.removeEventListener('storage', syncAuth);
        };
    }, []);

    useEffect(() => {
        if (authKey === 'anon') {
            if (pollTimer.current) {
                clearTimeout(pollTimer.current);
                pollTimer.current = null;
            }
            optimisticTimestamps.current = {};
            rerunAfter.current = false;
            lastFetchedAt.current = 0;
            setInventoryData({ summary: {}, products: [] });
            return undefined;
        }

        let active = true;
        const user = getAuthUser();

        if (canLoadInventory(user)) {
            // refreshIfStale: a remount (e.g. React StrictMode in dev) joins the first load instead of repeating it.
            refreshIfStale().finally(() => {
                if (active && getAuthToken()) {
                    schedulePoll(INVENTORY_POLL_INTERVAL_MS);
                }
            });
        }

        let inventoryChannel = null;
        let productChannel = null;

        const handleInventoryUpdated = (e) => {
            const updateProductRecursively = (products) => {
                return products.map(p => {
                    if (p.id === e.productId) {
                        return { ...p, stock: e.newQuantity, sales_count: e.salesCount };
                    }
                    if (p.variants && p.variants.length > 0) {
                        return { ...p, variants: updateProductRecursively(p.variants) };
                    }
                    return p;
                });
            };
            setInventoryData(prev => ({
                ...prev,
                products: updateProductRecursively(prev.products || [])
            }));
        };

        const handleProductUpdated = (e) => {
            const updateProductRecursively = (products) => {
                return products.map(p => {
                    if (p.id === e.productId) {
                        return { ...p, ...e.changedFields };
                    }
                    if (p.variants && p.variants.length > 0) {
                        return { ...p, variants: updateProductRecursively(p.variants) };
                    }
                    return p;
                });
            };
            setInventoryData(prev => ({
                ...prev,
                products: updateProductRecursively(prev.products || [])
            }));
        };

        if (canSubscribeChannel(user, 'inventory')) {
            inventoryChannel = echo.private('inventory')
                .listen('.InventoryUpdated', handleInventoryUpdated);
        }

        if (canSubscribeChannel(user, 'products')) {
            productChannel = echo.private('products')
                .listen('.ProductUpdated', handleProductUpdated);
        }

        return () => {
            active = false;
            if (pollTimer.current) {
                clearTimeout(pollTimer.current);
                pollTimer.current = null;
            }
            if (inventoryChannel) {
                inventoryChannel.stopListening('.InventoryUpdated', handleInventoryUpdated);
                if (!getAuthToken()) {
                    echo.leaveChannel('private-inventory');
                }
            }
            if (productChannel) {
                productChannel.stopListening('.ProductUpdated', handleProductUpdated);
                if (!getAuthToken()) {
                    echo.leaveChannel('private-products');
                }
            }
        };
    }, [authKey, refreshIfStale, schedulePoll]);

    const debouncePoll = () => {
        schedulePoll(REALTIME_DEBOUNCE_POLL_MS);
    };

    const optimisticUpdateStock = (id, newStock) => {
        const now = Date.now();
        optimisticTimestamps.current[id] = { time: now, action: 'update', newStock };
        
        let previousState = null;
        
        setInventoryData(prev => {
            const exists = prev.products.find(p => p.id === id);
            if (exists) {
                previousState = { ...exists };
                const newProducts = prev.products.map(p => p.id === id ? { ...p, stock: newStock } : p);
                return { ...prev, products: newProducts };
            }
            return prev;
        });
        
        return {
            commit: () => debouncePoll(),
            rollback: () => {
                if (previousState) {
                    setInventoryData(prev => ({
                        ...prev,
                        products: prev.products.map(p => p.id === id ? previousState : p)
                    }));
                }
                delete optimisticTimestamps.current[id];
            }
        };
    };

    return (
        <InventoryContext.Provider value={{ 
            inventory: inventoryData.products, 
            inventorySummary: inventoryData.summary,
            optimisticUpdateStock, 
            refetch: fetchInventory,
            refreshIfStale
        }}>
            {children}
        </InventoryContext.Provider>
    );
};
