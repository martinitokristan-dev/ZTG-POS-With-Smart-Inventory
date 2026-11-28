<?php

use App\Enums\UserRole;
use App\Models\User;
use Illuminate\Support\Facades\Broadcast;

/*
|--------------------------------------------------------------------------
| Broadcast Channel Authorization
|--------------------------------------------------------------------------
|
| Dynamic RBAC-backed private channels so custom roles and Technical Operations
| receive real-time Pusher updates based on their effective module permissions.
|
*/

$hasAnyModuleView = static function (User $user, array $modules): bool {
    foreach ($modules as $module) {
        if ($user->hasPermission($module, 'can_view')) {
            return true;
        }
    }

    return false;
};

$isPrivilegedBroadcastRole = static function (User $user): bool {
    $role = is_object($user->role) ? $user->role->value : (string) $user->role;

    return in_array(strtolower($role), [
        'admin',
        'administrator',
        strtolower(UserRole::TECHNICAL_OPERATIONS->value),
    ], true);
};

// Inventory Channel (stock level updates): users with inventory/catalog/POS/dashboard/reservation view or privileged roles
Broadcast::channel('inventory', function (User $user) use ($hasAnyModuleView, $isPrivilegedBroadcastRole) {
    return $isPrivilegedBroadcastRole($user)
        || $hasAnyModuleView($user, ['inventory', 'products', 'pos', 'dashboard', 'reservations', 'system_status']);
});

// Products Channel (price/metadata updates): users with catalog/inventory/POS/dashboard view or privileged roles
Broadcast::channel('products', function (User $user) use ($hasAnyModuleView, $isPrivilegedBroadcastRole) {
    return $isPrivilegedBroadcastRole($user)
        || $hasAnyModuleView($user, ['products', 'inventory', 'pos', 'dashboard', 'system_status']);
});

// Transactions Channel (minimal {id, cashier_id, status} signal): sales/history/POS/reports/dashboard viewers or privileged roles
Broadcast::channel('transactions', function (User $user) use ($hasAnyModuleView, $isPrivilegedBroadcastRole) {
    return $isPrivilegedBroadcastRole($user)
        || $hasAnyModuleView($user, ['history_logs', 'sales_log', 'pos', 'dashboard', 'reports', 'system_status']);
});

// Reservations Channel (holds & order status): reservation/dashboard viewers or privileged roles
Broadcast::channel('reservations', function (User $user) use ($hasAnyModuleView, $isPrivilegedBroadcastRole) {
    return $isPrivilegedBroadcastRole($user)
        || $hasAnyModuleView($user, ['reservations', 'dashboard', 'system_status']);
});

// Notifications Channel (includes security alerts): Admin, Supervisor, Technical Operations, or roles with history_logs view
Broadcast::channel('notifications', function (User $user) use ($hasAnyModuleView, $isPrivilegedBroadcastRole) {
    $role = is_object($user->role) ? $user->role->value : (string) $user->role;

    return $isPrivilegedBroadcastRole($user)
        || strcasecmp($role, UserRole::SUPERVISOR->value) === 0
        || $hasAnyModuleView($user, ['history_logs', 'system_status']);
});
