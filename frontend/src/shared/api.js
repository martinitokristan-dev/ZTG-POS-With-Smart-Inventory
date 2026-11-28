import axios from 'axios';
import { getAuthToken, removeAuthToken, removeAuthUser } from './auth';
import { applyFriendlyError } from './utils/friendlyError';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || '/api',
    headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest'
    }
});

// Auto-attach bearer token to header of all API requests
api.interceptors.request.use((config) => {
    const token = getAuthToken();
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
}, (error) => {
    return Promise.reject(error);
});

// Plain-language error messages + auto-handle token expiration (401 response)
api.interceptors.response.use(
    (response) => response,
    (error) => {
        applyFriendlyError(error);
        if (error.response && error.response.status === 401) {
            removeAuthToken();
            removeAuthUser();
            window.dispatchEvent(new Event('auth_user_updated'));
            if (window.location.pathname !== '/login') {
                window.location.href = '/login';
            }
        }
        return Promise.reject(error);
    }
);

export default api;
