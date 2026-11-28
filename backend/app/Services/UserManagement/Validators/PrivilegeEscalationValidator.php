<?php

namespace App\Services\UserManagement\Validators;

use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * PrivilegeEscalationValidator — Enforces RBAC hierarchy boundaries across user, role,
 * and permission-override management so non-Admin actors with `user_management` cannot
 * escalate their own privileges or take over higher-privileged accounts or roles.
 */
class PrivilegeEscalationValidator
{
    /** Role names reserved exclusively for system administrators. */
    private const ADMIN_ROLES = ['admin', 'administrator'];

    /** Privileged role names that non-Admin actors cannot assign, create, or modify. */
    private const PRIVILEGED_ROLES = ['admin', 'administrator', 'technical operations', 'supervisor'];

    /** Protected default system usernames that cannot be hijacked or demoted. */
    private const PROTECTED_USERNAMES = ['admin', 'techops'];

    /** Permission action flags checked when verifying an actor cannot grant or take over unheld permissions. */
    private const PERMISSION_ACTIONS = ['has_access', 'can_view', 'can_create', 'can_edit', 'can_delete'];

    /**
     * Check whether a user holds the Administrator role.
     *
     * @param  User|null  $user
     * @return bool
     */
    public function isAdmin(?User $user): bool
    {
        if (! $user) {
            return false;
        }

        $roleName = strtolower(trim($this->resolveRoleName($user)));

        return in_array($roleName, self::ADMIN_ROLES, true);
    }

    /**
     * Check whether a role name is privileged (Admin, Administrator, Technical Operations, or Supervisor).
     *
     * @param  string|null  $roleName
     * @return bool
     */
    public function isPrivilegedRole(?string $roleName): bool
    {
        $normalized = strtolower(trim((string) $roleName));

        return $normalized !== '' && in_array($normalized, self::PRIVILEGED_ROLES, true);
    }

    /**
     * Check whether a user account is privileged (Admin, Technical Operations, Supervisor, or default system account).
     *
     * @param  User  $user
     * @return bool
     */
    public function isPrivilegedAccount(User $user): bool
    {
        if ($this->isPrivilegedRole($this->resolveRoleName($user))) {
            return true;
        }

        $username = strtolower(trim((string) $user->username));

        return in_array($username, self::PROTECTED_USERNAMES, true);
    }

    /**
     * Guard employee creation against non-Admin creation of privileged or higher-permission accounts.
     *
     * @param  User|null  $actor
     * @param  string     $targetRole
     * @return void
     * @throws HttpException When a non-Admin attempts to create a privileged or higher-permission role account.
     */
    public function assertCanCreateEmployee(?User $actor, string $targetRole): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($this->isPrivilegedRole($targetRole)) {
            $this->deny('Only an Administrator can create accounts with the ' . $targetRole . ' role.');
        }

        $role = Role::with('permissions')->where('name', $targetRole)->first();
        if ($role) {
            $this->assertActorHoldsRolePermissions($actor, $role);
        }
    }

    /**
     * Guard employee updates against privileged/higher-permission takeover, role escalation, and self-escalation.
     *
     * @param  User|null             $actor
     * @param  User                  $target
     * @param  array<string, mixed>  $data
     * @return void
     * @throws HttpException|ValidationException
     */
    public function assertCanModifyEmployee(?User $actor, User $target, array $data): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            $this->assertProtectedAccountIntegrity($target, $data);

            return;
        }

        if ($this->isPrivilegedAccount($target)) {
            $this->deny('Only an Administrator can modify Admin, Technical Operations, or Supervisor accounts.');
        }

        $requestedRole = $this->extractTrimmedString($data, 'role');
        if ($requestedRole !== null && $this->isPrivilegedRole($requestedRole)) {
            $this->deny('Only an Administrator can assign the ' . $requestedRole . ' role.');
        }

        if ($actor->id === $target->id) {
            $this->assertNoSelfRoleOrStatusChange($actor, $target, $data);

            return;
        }

        $this->assertActorDominatesUser($actor, $target);

        if ($requestedRole !== null && strcasecmp($requestedRole, $this->resolveRoleName($target)) !== 0) {
            $role = Role::with('permissions')->where('name', $requestedRole)->first();
            if ($role) {
                $this->assertActorHoldsRolePermissions($actor, $role);
            }
        }
    }

    /**
     * Guard employee status toggles against non-Admin deactivation of privileged, higher-permission, or own accounts.
     *
     * @param  User|null  $actor
     * @param  User       $target
     * @return void
     * @throws HttpException
     */
    public function assertCanToggleEmployee(?User $actor, User $target): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($this->isPrivilegedAccount($target)) {
            $this->deny('Only an Administrator can change the status of Admin, Technical Operations, or Supervisor accounts.');
        }

        if ($actor->id === $target->id) {
            $this->deny('You cannot change your own account status.');
        }

        $this->assertActorDominatesUser($actor, $target);
    }

    /**
     * Guard resending verification (which revokes tokens and re-locks an account) against privileged or higher-permission targets.
     *
     * @param  User|null  $actor
     * @param  User       $target
     * @return void
     * @throws HttpException
     */
    public function assertCanResendVerification(?User $actor, User $target): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($this->isPrivilegedAccount($target)) {
            $this->deny('Only an Administrator can reset verification for Admin, Technical Operations, or Supervisor accounts.');
        }

        if ($actor->id !== $target->id) {
            $this->assertActorDominatesUser($actor, $target);
        }
    }

    /**
     * Guard custom role creation against privileged role names or permissions the actor does not hold.
     *
     * @param  User|null                             $actor
     * @param  string                                $roleName
     * @param  array<string, array<string, mixed>>   $permissions
     * @return void
     * @throws HttpException
     */
    public function assertCanCreateRole(?User $actor, string $roleName, array $permissions): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($this->isPrivilegedRole($roleName)) {
            $this->deny('Only an Administrator can create a privileged role.');
        }

        $this->assertActorHoldsPermissions($actor, $permissions);
    }

    /**
     * Guard role updates against modifying system/higher-permission roles or granting permissions the actor lacks.
     *
     * @param  User|null             $actor
     * @param  Role                  $role
     * @param  array<string, mixed>  $data
     * @return void
     * @throws HttpException
     */
    public function assertCanModifyRole(?User $actor, Role $role, array $data): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($role->is_system || $this->isPrivilegedRole($role->name)) {
            $this->deny("Only an Administrator can modify the system role '{$role->name}'.");
        }

        $role->loadMissing('permissions');
        $this->assertActorHoldsRolePermissions($actor, $role);

        $newName = $this->extractTrimmedString($data, 'name');
        if ($newName !== null && $this->isPrivilegedRole($newName)) {
            $this->deny('Only an Administrator can use a privileged role name.');
        }

        if (isset($data['permissions']) && is_array($data['permissions'])) {
            $this->assertActorHoldsPermissions($actor, $data['permissions']);
        }
    }

    /**
     * Guard role deletion against non-Admin attempts to delete system or higher-permission custom roles.
     *
     * @param  User|null  $actor
     * @param  Role       $role
     * @return void
     * @throws HttpException
     */
    public function assertCanDeleteRole(?User $actor, Role $role): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($role->is_system || $this->isPrivilegedRole($role->name)) {
            $this->deny("Only an Administrator can delete the system role '{$role->name}'.");
        }

        $role->loadMissing('permissions');
        $this->assertActorHoldsRolePermissions($actor, $role);
    }

    /**
     * Guard assigning a user to a role against privileged/higher-permission escalation or self-assignment.
     *
     * @param  User|null  $actor
     * @param  Role       $role
     * @param  User       $target
     * @return void
     * @throws HttpException
     */
    public function assertCanAssignUserToRole(?User $actor, Role $role, User $target): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($this->isPrivilegedRole($role->name)) {
            $this->deny("Only an Administrator can assign users to the '{$role->name}' role.");
        }

        if ($this->isPrivilegedAccount($target)) {
            $this->deny('Only an Administrator can change the role of Admin, Technical Operations, or Supervisor accounts.');
        }

        if ($actor->id === $target->id) {
            $this->deny('You cannot change your own role.');
        }

        $this->assertActorDominatesUser($actor, $target);

        $role->loadMissing('permissions');
        $this->assertActorHoldsRolePermissions($actor, $role);
    }

    /**
     * Guard removing or reassigning a user from a role against privileged or higher-permission manipulation.
     *
     * @param  User|null    $actor
     * @param  Role         $role
     * @param  User         $target
     * @param  string|null  $targetRoleName
     * @return void
     * @throws HttpException
     */
    public function assertCanRemoveUserFromRole(?User $actor, Role $role, User $target, ?string $targetRoleName = null): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($this->isPrivilegedRole($role->name) || $this->isPrivilegedAccount($target)) {
            $this->deny('Only an Administrator can reassign Admin, Technical Operations, or Supervisor accounts.');
        }

        if ($targetRoleName !== null && $this->isPrivilegedRole($targetRoleName)) {
            $this->deny("Only an Administrator can assign users to the '{$targetRoleName}' role.");
        }

        if ($actor->id === $target->id) {
            $this->deny('You cannot change your own role.');
        }

        $role->loadMissing('permissions');
        $this->assertActorHoldsRolePermissions($actor, $role);
        $this->assertActorDominatesUser($actor, $target);

        if ($targetRoleName !== null && trim($targetRoleName) !== '') {
            $destination = Role::with('permissions')->where('name', trim($targetRoleName))->first();
            if ($destination) {
                $this->assertActorHoldsRolePermissions($actor, $destination);
            }
        }
    }

    /**
     * Guard user permission overrides against self-escalation, higher-permission targets, or granting unheld permissions.
     *
     * @param  User|null                            $actor
     * @param  User                                 $target
     * @param  array<string, array<string, mixed>>  $overrides
     * @return void
     * @throws HttpException
     */
    public function assertCanUpdateUserOverrides(?User $actor, User $target, array $overrides): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($actor->id === $target->id) {
            $this->deny('You cannot modify your own permissions.');
        }

        if ($this->isPrivilegedAccount($target)) {
            $this->deny('Only an Administrator can modify permissions for Admin, Technical Operations, or Supervisor accounts.');
        }

        $this->assertActorDominatesUser($actor, $target);
        $this->assertActorHoldsPermissions($actor, $overrides);
    }

    /**
     * Guard resetting user permission overrides against self-modification, privileged targets, or restoring unheld permissions.
     *
     * @param  User|null  $actor
     * @param  User       $target
     * @return void
     * @throws HttpException
     */
    public function assertCanResetUserOverrides(?User $actor, User $target): void
    {
        if (! $actor || $this->isAdmin($actor)) {
            return;
        }

        if ($actor->id === $target->id) {
            $this->deny('You cannot reset your own permissions.');
        }

        if ($this->isPrivilegedAccount($target)) {
            $this->deny('Only an Administrator can reset permissions for Admin, Technical Operations, or Supervisor accounts.');
        }

        $this->assertActorDominatesUser($actor, $target);
    }

    // Prevent any actor (even Admin) from locking out or demoting the default admin/techops accounts via PUT /employees.
    private function assertProtectedAccountIntegrity(User $target, array $data): void
    {
        $username = strtolower(trim((string) $target->username));
        $newStatus = $this->extractTrimmedString($data, 'status');
        $newRole = $this->extractTrimmedString($data, 'role');

        if ($username === 'admin') {
            if ($newStatus !== null && strcasecmp($newStatus, UserStatus::INACTIVE->value) === 0) {
                throw ValidationException::withMessages([
                    'status' => ['Cannot deactivate the default administrator (admin).'],
                ]);
            }

            if ($newRole !== null && strcasecmp($newRole, UserRole::ADMIN->value) !== 0) {
                throw ValidationException::withMessages([
                    'role' => ['The default system administrator cannot be reassigned from the Admin role.'],
                ]);
            }
        }

        if ($username === 'techops' && $newRole !== null && strcasecmp($newRole, UserRole::TECHNICAL_OPERATIONS->value) !== 0) {
            throw ValidationException::withMessages([
                'role' => ['The default techops account cannot be reassigned from the Technical Operations role.'],
            ]);
        }
    }

    // Non-Admin users cannot change their own role or status through User Management.
    private function assertNoSelfRoleOrStatusChange(User $actor, User $target, array $data): void
    {
        if ($actor->id !== $target->id) {
            return;
        }

        $requestedRole = $this->extractTrimmedString($data, 'role');
        if ($requestedRole !== null && strcasecmp($requestedRole, $this->resolveRoleName($target)) !== 0) {
            $this->deny('You cannot change your own role.');
        }

        $requestedStatus = $this->extractTrimmedString($data, 'status');
        $currentStatus = is_object($target->status) ? $target->status->value : (string) $target->status;
        if ($requestedStatus !== null && strcasecmp($requestedStatus, $currentStatus) !== 0) {
            $this->deny('You cannot change your own account status.');
        }
    }

    // Ensure the non-Admin actor holds all effective permissions AND base-role permissions of the target user.
    private function assertActorDominatesUser(User $actor, User $target): void
    {
        $actorMatrix = $this->resolveEffectiveMatrix($actor);
        $targetMatrix = $this->resolveEffectiveMatrix($target);

        $this->assertMatrixSubset(
            $actorMatrix,
            $targetMatrix,
            "You cannot manage this account because it holds '%s' (%s) permission that your account does not hold."
        );

        $targetRoleName = $this->resolveRoleName($target);
        if ($targetRoleName === '') {
            return;
        }

        $baseRole = Role::with('permissions')->where('name', $targetRoleName)->first();
        if ($baseRole) {
            $this->assertRoleSubsetOfMatrix($actorMatrix, $baseRole);
        }
    }

    // Ensure every granted permission flag in a matrix is already held by the non-Admin actor.
    private function assertActorHoldsPermissions(User $actor, array $permissions): void
    {
        $actorMatrix = $this->resolveEffectiveMatrix($actor);

        $this->assertMatrixSubset(
            $actorMatrix,
            $permissions,
            "You cannot grant '%s' (%s) permission that your own account does not hold."
        );
    }

    // Ensure every permission enabled on a target Role is already held by the non-Admin actor.
    private function assertActorHoldsRolePermissions(User $actor, Role $role): void
    {
        $this->assertRoleSubsetOfMatrix($this->resolveEffectiveMatrix($actor), $role);
    }

    // Check every enabled permission on a Role against a pre-resolved actor permission matrix.
    private function assertRoleSubsetOfMatrix(array $actorMatrix, Role $role): void
    {
        $roleMatrix = [];
        foreach ($role->permissions as $perm) {
            if (! $perm->has_access) {
                continue;
            }
            $roleMatrix[$perm->module] = [
                'has_access' => (bool) $perm->has_access,
                'can_view'   => (bool) $perm->can_view,
                'can_create' => (bool) $perm->can_create,
                'can_edit'   => (bool) $perm->can_edit,
                'can_delete' => (bool) $perm->can_delete,
            ];
        }

        $this->assertMatrixSubset(
            $actorMatrix,
            $roleMatrix,
            "You cannot manage or grant '%s' (%s) permission that your own account does not hold."
        );
    }

    // Verify every required module/action flag in $requiredMatrix is enabled in $actorMatrix.
    private function assertMatrixSubset(array $actorMatrix, array $requiredMatrix, string $messageFormat): void
    {
        $validModules = array_keys(RolePermissionSeeder::MODULES);

        foreach ($requiredMatrix as $module => $moduleData) {
            if (! in_array($module, $validModules, true) || ! is_array($moduleData)) {
                continue;
            }
            if (! (bool) ($moduleData['has_access'] ?? false)) {
                continue;
            }
            $this->assertModuleFlagsSubset($actorMatrix, $module, $moduleData, $messageFormat);
        }
    }

    // Check each requested flag on one module against the actor's pre-resolved permission matrix.
    private function assertModuleFlagsSubset(
        array $actorMatrix,
        string $module,
        array $moduleData,
        string $messageFormat
    ): void {
        $actorModule = $actorMatrix[$module] ?? [];

        foreach (self::PERMISSION_ACTIONS as $action) {
            $required = (bool) ($moduleData[$action] ?? false);
            $held = (bool) ($actorModule[$action] ?? false);
            if ($required && ! $held) {
                $this->deny(sprintf($messageFormat, $module, $action));
            }
        }
    }

    // Compute a user's effective permission matrix in O(1) queries, honoring unseeded fallback rules when needed.
    private function resolveEffectiveMatrix(User $user): array
    {
        $user->load('permissionOverrides');
        $roleName = $this->resolveRoleName($user);
        $hasDbRole = $roleName !== '' && Role::where('name', $roleName)->exists();

        if ($hasDbRole || $roleName === '' || $this->isAdmin($user)) {
            return $user->getEffectivePermissions();
        }

        $matrix = [];
        foreach (array_keys(RolePermissionSeeder::MODULES) as $module) {
            $hasAccess = $user->hasPermission($module, 'has_access');
            $matrix[$module] = [
                'has_access' => $hasAccess,
                'can_view'   => $hasAccess && $user->hasPermission($module, 'can_view'),
                'can_create' => $hasAccess && $user->hasPermission($module, 'can_create'),
                'can_edit'   => $hasAccess && $user->hasPermission($module, 'can_edit'),
                'can_delete' => $hasAccess && $user->hasPermission($module, 'can_delete'),
            ];
        }

        return $matrix;
    }

    // Safely extract a trimmed string field from untrusted payload arrays (returns null for missing or non-string values).
    private function extractTrimmedString(array $data, string $key): ?string
    {
        if (! array_key_exists($key, $data) || ! is_string($data[$key])) {
            return null;
        }

        return trim($data[$key]);
    }

    // Extract normalized string role name from a User model.
    private function resolveRoleName(User $user): string
    {
        return is_object($user->role) ? $user->role->value : (string) ($user->role ?? '');
    }

    // Abort with HTTP 403 Forbidden and a plain-language message preserved by ApiErrorResponse.
    private function deny(string $message): never
    {
        throw new HttpException(403, $message);
    }
}
