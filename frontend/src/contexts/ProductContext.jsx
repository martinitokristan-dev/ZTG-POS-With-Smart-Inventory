import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import api from '../shared/api';
import echo, { canSubscribeChannel } from '../lib/echo';
import { getAuthToken, getAuthUser } from '../shared/auth';
import { INVENTORY_POLL_INTERVAL_MS, REALTIME_DEBOUNCE_POLL_MS } from '../config/constants';

const ProductContext = createContext();

export const useProducts = () => useContext(ProductContext);

const normalizeRole = (user) => (
    typeof user?.role === 'object' ? (user.role.value || user.role.name || '') : (user?.role || '')
);

const readProductAuthKey = () => {
    const token = getAuthToken();
    const user = getAuthUser();
    if (!token || !user) return 'anon';
    return `${token}:${user.id ?? ''}:${normalizeRole(user)}:${canSubscribeChannel(user, 'products') ? 1 : 0}:${canSubscribeChannel(user, 'inventory') ? 1 : 0}`;
};

export const ProductProvider = ({ children }) => {
    const [products, setProducts] = useState([]);
    const [categories, setCategories] = useState([]);
    const [initialLoading, setInitialLoading] = useState(true);
    const [authKey, setAuthKey] = useState(readProductAuthKey);
    
    // Tracks { [id]: { time: number, action: 'update' | 'delete' } }
    const optimisticTimestamps = useRef({});
    const categoryOptimisticTimestamps = useRef({});
    const pollTimer = useRef(null);

    const fetchData = useCallback(async () => {
        const token = getAuthToken();
        if (!token) {
            setInitialLoading(false);
            return;
        }

        setInitialLoading(true);
        const fetchStart = Date.now();
        try {
            const [prodRes, catRes] = await Promise.all([
                api.get('/products?limit=25'),
                api.get('/categories')
            ]);
            
            const fetchedProductsRaw = Array.isArray(prodRes.data) ? prodRes.data : (prodRes.data?.data || []);
            const fetchedProducts = fetchedProductsRaw.map(p => ({
                ...p,
                price: parseFloat(p.price1 || 0),
                retail_price: parseFloat(p.price1 || 0)
            }));
            const fetchedCategories = Array.isArray(catRes.data) ? catRes.data : (catRes.data?.data || []);

            setCategories(prev => {
                const newMap = new Map(fetchedCategories.map(c => [c.id, c]));
                
                prev.forEach(existing => {
                    const opt = categoryOptimisticTimestamps.current[existing.id];
                    if (opt && opt.time > fetchStart) {
                        if (opt.action === 'update') {
                            newMap.set(existing.id, existing);
                        }
                    }
                });

                Object.keys(categoryOptimisticTimestamps.current).forEach(id => {
                    const opt = categoryOptimisticTimestamps.current[id];
                    if (opt && opt.time > fetchStart && opt.action === 'delete') {
                        newMap.delete(parseInt(id, 10) || id);
                    }
                });

                return Array.from(newMap.values()).sort((a, b) => a.name.localeCompare(b.name));
            });

            setProducts(prev => {
                const newMap = new Map(fetchedProducts.map(p => [p.id, p]));
                
                // Keep local optimistic state if it's newer
                prev.forEach(existing => {
                    const opt = optimisticTimestamps.current[existing.id];
                    if (opt && opt.time > fetchStart) {
                        if (opt.action === 'update') {
                            newMap.set(existing.id, existing);
                        }
                    }
                });

                // Ensure optimistically deleted items are not resurrected
                Object.keys(optimisticTimestamps.current).forEach(id => {
                    const opt = optimisticTimestamps.current[id];
                    if (opt && opt.time > fetchStart && opt.action === 'delete') {
                        // id is string in Object.keys
                        newMap.delete(parseInt(id, 10) || id);
                    }
                });

                return Array.from(newMap.values());
            });
        } catch (err) {
            console.error("Failed to load products/categories:", err);
        } finally {
            setInitialLoading(false);
        }
    }, []);

    const schedulePoll = useCallback((delay = INVENTORY_POLL_INTERVAL_MS) => { // 5 minutes fallback
        if (pollTimer.current) clearTimeout(pollTimer.current);
        if (!getAuthToken()) return;
        pollTimer.current = setTimeout(() => {
            if (!getAuthToken()) return;
            fetchData().finally(() => {
                if (getAuthToken()) schedulePoll();
            });
        }, delay);
    }, [fetchData]);

    useEffect(() => {
        const syncAuth = () => setAuthKey(readProductAuthKey());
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
            categoryOptimisticTimestamps.current = {};
            setProducts([]);
            setCategories([]);
            setInitialLoading(false);
            return undefined;
        }

        let active = true;
        fetchData().finally(() => {
            if (active && getAuthToken()) {
                schedulePoll(INVENTORY_POLL_INTERVAL_MS);
            }
        });

        const user = getAuthUser();
        let productChannel = null;
        let inventoryChannel = null;

        const handleProductUpdated = (e) => {
            setProducts(prev => prev.map(p => {
                if (p.id === e.productId) {
                    const newStatus = e.changedFields.status ?? p.status;
                    const newVariants = p.variants ? p.variants.map(v => ({
                        ...v,
                        status: newStatus === 'Disabled' ? 'Disabled' : (v.status === 'Disabled' ? 'Active' : v.status)
                    })) : p.variants;
                    return {
                        ...p,
                        ...e.changedFields,
                        status: newStatus,
                        variants: newVariants,
                        price: parseFloat(e.changedFields.price1 ?? p.price1 ?? p.price),
                        retail_price: parseFloat(e.changedFields.price1 ?? p.price1 ?? p.retail_price)
                    };
                }
                return p;
            }));
        };

        const handleInventoryUpdated = (e) => {
            const updateProductRecursively = (productsList) => {
                return productsList.map(p => {
                    let updated = p;
                    if (p.id === e.productId) {
                        updated = { ...updated, stock: e.newQuantity };
                    }
                    if (p.variants && p.variants.length > 0) {
                        updated = { ...updated, variants: updateProductRecursively(p.variants) };
                    }
                    return updated;
                });
            };
            setProducts(prev => updateProductRecursively(prev));
        };

        if (canSubscribeChannel(user, 'products')) {
            productChannel = echo.private('products')
                .listen('.ProductUpdated', handleProductUpdated);
        }

        if (canSubscribeChannel(user, 'inventory')) {
            inventoryChannel = echo.private('inventory')
                .listen('.InventoryUpdated', handleInventoryUpdated);
        }

        return () => {
            active = false;
            if (pollTimer.current) {
                clearTimeout(pollTimer.current);
                pollTimer.current = null;
            }
            if (productChannel) {
                productChannel.stopListening('.ProductUpdated', handleProductUpdated);
                if (!getAuthToken()) {
                    echo.leaveChannel('private-products');
                }
            }
            if (inventoryChannel) {
                inventoryChannel.stopListening('.InventoryUpdated', handleInventoryUpdated);
                if (!getAuthToken()) {
                    echo.leaveChannel('private-inventory');
                }
            }
        };
    }, [authKey, fetchData, schedulePoll]);

    const debouncePoll = () => {
        schedulePoll(REALTIME_DEBOUNCE_POLL_MS);
    };

    /**
     * Search products from server for POS instant search.
     * Returns flat product + variant list matching the query.
     */
    const searchPosProducts = useCallback(async (searchQuery, categoryId = null) => {
        const token = (sessionStorage.getItem('auth_token') ?? localStorage.getItem('auth_token'));
        if (!token) return [];
        try {
            const params = new URLSearchParams();
            if (searchQuery && searchQuery.trim()) params.set('search', searchQuery.trim());
            if (categoryId) params.set('category_id', categoryId);
            params.set('limit', '25');
            const res = await api.get(`/products?${params.toString()}`);
            const raw = Array.isArray(res.data) ? res.data : (res.data?.data || []);
            return raw.map(p => ({
                ...p,
                price: parseFloat(p.price1 || 0),
                retail_price: parseFloat(p.price1 || 0)
            }));
        } catch (err) {
            console.error('POS product search failed:', err);
            return [];
        }
    }, []);

    const optimisticUpdateProduct = (id, newProductData) => {
        const now = Date.now();
        optimisticTimestamps.current[id] = { time: now, action: 'update' };
        
        let previousState = null;
        
        setProducts(prev => {
            const exists = prev.find(p => p.id === id);
            if (exists) {
                previousState = { ...exists };
                const merged = { ...exists, ...newProductData };
                if (newProductData.price1 !== undefined) {
                    merged.price = parseFloat(newProductData.price1 || 0);
                    merged.retail_price = parseFloat(newProductData.price1 || 0);
                }
                return prev.map(p => p.id === id ? merged : p);
            } else {
                const merged = { id, ...newProductData };
                merged.price = parseFloat(newProductData.price1 || 0);
                merged.retail_price = parseFloat(newProductData.price1 || 0);
                return [merged, ...prev]; // Push to front
            }
        });
        
        return {
            commit: () => debouncePoll(),
            rollback: () => {
                setProducts(prev => {
                    if (previousState) {
                        return prev.map(p => p.id === id ? previousState : p);
                    } else {
                        return prev.filter(p => p.id !== id);
                    }
                });
                delete optimisticTimestamps.current[id];
            }
        };
    };

    const optimisticDeleteProduct = (id) => {
        const now = Date.now();
        optimisticTimestamps.current[id] = { time: now, action: 'delete' };
        
        let previousState = null;
        
        setProducts(prev => {
            previousState = prev.find(p => p.id === id);
            return prev.filter(p => p.id !== id);
        });
        
        return {
            commit: () => debouncePoll(),
            rollback: () => {
                if (previousState) {
                    setProducts(prev => [...prev, previousState]);
                }
                delete optimisticTimestamps.current[id];
            }
        };
    };

    const optimisticUpdateCategory = (id, newCategoryData) => {
        const now = Date.now();
        categoryOptimisticTimestamps.current[id] = { time: now, action: 'update' };
        
        let previousState = null;
        
        setCategories(prev => {
            const exists = prev.find(c => c.id === id);
            let next;
            if (exists) {
                previousState = { ...exists };
                next = prev.map(c => c.id === id ? { ...c, ...newCategoryData } : c);
            } else {
                next = [{ id, ...newCategoryData }, ...prev];
            }
            return next.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        });
        
        return {
            commit: () => debouncePoll(),
            rollback: () => {
                setCategories(prev => {
                    if (previousState) {
                        return prev.map(c => c.id === id ? previousState : c);
                    } else {
                        return prev.filter(c => c.id !== id);
                    }
                });
                delete categoryOptimisticTimestamps.current[id];
            }
        };
    };

    const optimisticDeleteCategory = (id) => {
        const now = Date.now();
        categoryOptimisticTimestamps.current[id] = { time: now, action: 'delete' };
        
        let previousState = null;
        
        setCategories(prev => {
            previousState = prev.find(c => c.id === id);
            return prev.filter(c => c.id !== id);
        });
        
        return {
            commit: () => debouncePoll(),
            rollback: () => {
                if (previousState) {
                    setCategories(prev => [...prev, previousState]);
                }
                delete categoryOptimisticTimestamps.current[id];
            }
        };
    };

    return (
        <ProductContext.Provider value={{ 
            products, 
            categories, 
            initialLoading,
            optimisticUpdateProduct, 
            optimisticDeleteProduct, 
            optimisticUpdateCategory,
            optimisticDeleteCategory,
            refetch: fetchData,
            searchPosProducts
        }}>
            {children}
        </ProductContext.Provider>
    );
};
