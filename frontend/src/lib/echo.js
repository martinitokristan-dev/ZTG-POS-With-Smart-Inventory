import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

// Laravel Echo requires Pusher to be on the window object
window.Pusher = Pusher;

const apiBaseUrl = import.meta.env.VITE_API_URL || '';
// Resolve absolute auth endpoint for cross-origin deployments (e.g. static Vercel frontend calling Render backend)
const resolvedAuthEndpoint = apiBaseUrl.includes('://')
    ? (apiBaseUrl.endsWith('/') ? apiBaseUrl : apiBaseUrl + '/') + 'broadcasting/auth'
    : '/api/broadcasting/auth';

const echoInstance = new Echo({
    broadcaster: 'pusher',
    key: import.meta.env.VITE_PUSHER_APP_KEY || '',
    cluster: import.meta.env.VITE_PUSHER_APP_CLUSTER || 'mt1',
    forceTLS: true,
    authEndpoint: resolvedAuthEndpoint,
    auth: {
        headers: {
            // Using a getter ensures the token is dynamically fetched
            // at the exact moment of connection / subscription auth
            get Authorization() {
                const token = (sessionStorage.getItem('auth_token') ?? localStorage.getItem('auth_token'));
                return token ? `Bearer ${token}` : '';
            }
        }
    }
});

try {
    echoInstance.connector.pusher.connection.bind('connected', () => {
        console.log('[Echo] Connected to Pusher successfully.');
    });
    echoInstance.connector.pusher.connection.bind('failed', (err) => {
        console.warn('[Echo] Connection to Pusher failed:', err);
    });
    echoInstance.connector.pusher.connection.bind('error', (err) => {
        console.error('[Echo] Pusher connection error:', err);
    });
} catch (e) {
    console.error('[Echo] Failed to bind connection listeners:', e);
}

const CHANNEL_VIEW_MODULES = {
    inventory: ['inventory', 'products', 'pos', 'dashboard', 'reservations', 'system_status'],
    products: ['products', 'inventory', 'pos', 'dashboard', 'system_status'],
    transactions: ['history_logs', 'sales_log', 'pos', 'dashboard', 'reports', 'system_status'],
    reservations: ['reservations', 'dashboard', 'system_status'],
    notifications: ['history_logs', 'system_status'],
};

const normalizeRole = (user) => (
    typeof user?.role === 'object' ? (user.role.value || user.role.name || '') : String(user?.role || '')
);

export const hasModuleViewPermission = (user, moduleKey) => Boolean(
    user?.permissions?.[moduleKey]?.has_access && user?.permissions?.[moduleKey]?.can_view
);

/**
 * Mirrors backend/routes/channels.php authorization so the frontend only subscribes
 * to private Pusher channels the authenticated user is permitted to join.
 */
export function canSubscribeChannel(user, channelName) {
    if (!user) return false;
    const role = normalizeRole(user).toLowerCase();
    if (role === 'admin' || role === 'administrator' || role === 'technical operations') {
        return true;
    }
    if (channelName === 'notifications' && role === 'supervisor') {
        return true;
    }
    const modules = CHANNEL_VIEW_MODULES[channelName];
    if (!modules) return false;
    return modules.some((mod) => hasModuleViewPermission(user, mod));
}

export default echoInstance;
