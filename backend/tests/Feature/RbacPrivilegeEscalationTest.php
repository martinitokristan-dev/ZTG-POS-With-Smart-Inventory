<?php

namespace Tests\Feature;

use App\Enums\UserStatus;
use App\Models\Role;
use App\Models\RolePermission;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class RbacPrivilegeEscalationTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $techOps;
    private User $cashier;
    private User $manager;
    private User $clerk;
    private Role $clerkRole;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(RolePermissionSeeder::class);

        $this->admin = User::create([
            'full_name'         => 'System Administrator',
            'phone_number'      => '09123456789',
            'email'             => 'admin@ztg.com',
            'username'          => 'admin',
            'password'          => Hash::make('AdminPass*123'),
            'pin'               => '1234',
            'role'              => 'Admin',
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        $this->techOps = User::firstOrCreate(
            ['username' => 'techops'],
            [
                'full_name'         => 'Tech Ops',
                'phone_number'      => '09112233445',
                'email'             => 'techops@ztg.com',
                'password'          => Hash::make('TechPass*123'),
                'pin'               => '9999',
                'role'              => 'Technical Operations',
                'status'            => UserStatus::ACTIVE,
                'email_verified_at' => now(),
            ]
        );
        $this->techOps->update(['role' => 'Technical Operations', 'status' => UserStatus::ACTIVE, 'email_verified_at' => now()]);

        $this->cashier = User::create([
            'full_name'         => 'Jane Cashier',
            'phone_number'      => '09987654321',
            'email'             => 'cashier@ztg.com',
            'username'          => 'cashier1',
            'password'          => Hash::make('CashierPass*123'),
            'pin'               => '5678',
            'role'              => 'Cashier',
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        // Custom delegated manager with user_management + inventory/products view (no system_status/settings/pos/reports)
        $managerRole = Role::create([
            'name'        => 'Delegated Manager',
            'description' => 'Can manage non-privileged staff and inventory',
            'is_system'   => false,
        ]);
        foreach ([
            'user_management' => [true, true, true, true, true],
            'inventory'       => [true, true, false, false, false],
            'products'        => [true, true, false, false, false],
        ] as $module => [$access, $view, $create, $edit, $delete]) {
            RolePermission::create([
                'role_id'    => $managerRole->id,
                'module'     => $module,
                'has_access' => $access,
                'can_view'   => $view,
                'can_create' => $create,
                'can_edit'   => $edit,
                'can_delete' => $delete,
            ]);
        }

        $this->manager = User::create([
            'full_name'         => 'Delegated Manager',
            'phone_number'      => '09171112222',
            'email'             => 'manager@ztg.com',
            'username'          => 'manager1',
            'password'          => Hash::make('Manager*123'),
            'pin'               => '2468',
            'role'              => 'Delegated Manager',
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        $this->clerkRole = Role::create([
            'name'        => 'Inventory Clerk',
            'description' => 'Read-only inventory visibility',
            'is_system'   => false,
        ]);
        RolePermission::create([
            'role_id'    => $this->clerkRole->id,
            'module'     => 'inventory',
            'has_access' => true,
            'can_view'   => true,
            'can_create' => false,
            'can_edit'   => false,
            'can_delete' => false,
        ]);

        $this->clerk = User::create([
            'full_name'         => 'Bob Clerk',
            'phone_number'      => '09173334444',
            'email'             => 'clerk@ztg.com',
            'username'          => 'clerk1',
            'password'          => Hash::make('Clerk*123'),
            'pin'               => '1357',
            'role'              => 'Inventory Clerk',
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);
    }

    /* ─── Employee Escalation Guards ───────────────────────── */

    public function test_non_admin_cannot_create_privileged_role_accounts(): void
    {
        Mail::fake();

        foreach (['Admin', 'Technical Operations'] as $role) {
            $this->actingAs($this->manager)->postJson('/api/employees', [
                'full_name'    => 'Escalated User',
                'phone_number' => '09179990000',
                'email'        => strtolower(str_replace(' ', '', $role)) . '.new@ztg.com',
                'username'     => 'new_' . strtolower(str_replace(' ', '_', $role)),
                'role'         => $role,
            ])->assertStatus(403);
        }

        $this->assertDatabaseMissing('users', ['username' => 'new_admin']);
        $this->assertDatabaseMissing('users', ['username' => 'new_technical_operations']);
    }

    public function test_non_admin_cannot_modify_toggle_or_relock_privileged_accounts(): void
    {
        Mail::fake();

        foreach ([$this->admin, $this->techOps] as $target) {
            $originalPassword = $target->password;

            // Cannot edit credentials, role, or status
            $this->actingAs($this->manager)->putJson("/api/employees/{$target->id}", [
                'full_name'    => 'Hijacked',
                'phone_number' => '09170009999',
                'email'        => $target->email,
                'username'     => $target->username,
                'password'     => 'Hacked*999',
                'role'         => 'Inventory Clerk',
                'status'       => 'Inactive',
            ])->assertStatus(403);

            // Cannot deactivate via toggle
            $this->actingAs($this->manager)->patchJson("/api/employees/{$target->id}/toggle")
                ->assertStatus(403);

            // Cannot re-lock via resend-verification
            $this->actingAs($this->manager)->postJson("/api/employees/{$target->id}/resend-verification")
                ->assertStatus(403);

            $target->refresh();
            $this->assertSame($originalPassword, $target->password);
            $this->assertSame(UserStatus::ACTIVE, $target->status);
            $this->assertNotNull($target->email_verified_at);
        }
    }

    public function test_non_admin_cannot_escalate_own_or_other_employee_role(): void
    {
        // Self role escalation via PUT /employees/{self}
        $this->actingAs($this->manager)->putJson("/api/employees/{$this->manager->id}", [
            'full_name'    => $this->manager->full_name,
            'phone_number' => $this->manager->phone_number,
            'email'        => $this->manager->email,
            'username'     => $this->manager->username,
            'role'         => 'Admin',
            'status'       => 'Active',
        ])->assertStatus(403);

        // Self status change via PUT /employees/{self} or toggle
        $this->actingAs($this->manager)->putJson("/api/employees/{$this->manager->id}", [
            'full_name'    => $this->manager->full_name,
            'phone_number' => $this->manager->phone_number,
            'email'        => $this->manager->email,
            'username'     => $this->manager->username,
            'role'         => 'Delegated Manager',
            'status'       => 'Inactive',
        ])->assertStatus(403);

        $this->actingAs($this->manager)->patchJson("/api/employees/{$this->manager->id}/toggle")
            ->assertStatus(403);

        // Promoting another user to Admin or Technical Operations
        $this->actingAs($this->manager)->putJson("/api/employees/{$this->clerk->id}", [
            'full_name'    => $this->clerk->full_name,
            'phone_number' => $this->clerk->phone_number,
            'email'        => $this->clerk->email,
            'username'     => $this->clerk->username,
            'role'         => 'Admin',
            'status'       => 'Active',
        ])->assertStatus(403);

        $this->assertSame('Inventory Clerk', $this->clerk->fresh()->role);
    }

    public function test_non_admin_can_still_manage_non_privileged_staff_within_own_permissions(): void
    {
        Mail::fake();

        $this->actingAs($this->manager)->postJson('/api/employees', [
            'full_name'    => 'New Clerk',
            'phone_number' => '09178889999',
            'email'        => 'newclerk@ztg.com',
            'username'     => 'newclerk1',
            'role'         => 'Inventory Clerk',
        ])->assertStatus(201);

        $this->actingAs($this->manager)->putJson("/api/employees/{$this->clerk->id}", [
            'full_name'    => 'Bob Clerk Updated',
            'phone_number' => '09173334444',
            'email'        => $this->clerk->email,
            'username'     => $this->clerk->username,
            'role'         => 'Inventory Clerk',
            'status'       => 'Active',
        ])->assertOk();
    }

    public function test_default_admin_cannot_be_deactivated_or_demoted_via_employee_update(): void
    {
        $this->actingAs($this->admin)->putJson("/api/employees/{$this->admin->id}", [
            'full_name'    => $this->admin->full_name,
            'phone_number' => $this->admin->phone_number,
            'email'        => $this->admin->email,
            'username'     => $this->admin->username,
            'role'         => 'Admin',
            'status'       => 'Inactive',
        ])->assertStatus(422)->assertJsonValidationErrors(['status']);

        $this->actingAs($this->admin)->putJson("/api/employees/{$this->admin->id}", [
            'full_name'    => $this->admin->full_name,
            'phone_number' => $this->admin->phone_number,
            'email'        => $this->admin->email,
            'username'     => $this->admin->username,
            'role'         => 'Cashier',
            'status'       => 'Active',
        ])->assertStatus(422)->assertJsonValidationErrors(['role']);
    }

    /* ─── Role Escalation Guards ───────────────────────────── */

    public function test_non_admin_cannot_assign_or_remove_privileged_roles_or_grant_unheld_role_permissions(): void
    {
        $adminRole   = Role::where('name', 'Admin')->firstOrFail();
        $techOpsRole = Role::where('name', 'Technical Operations')->firstOrFail();

        $unassigned = User::create([
            'full_name'         => 'Unassigned Staff',
            'email'             => 'unassigned@ztg.com',
            'username'          => 'unassigned1',
            'password'          => Hash::make('Pass*123'),
            'role'              => '',
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        // Cannot assign anyone to Admin or Technical Operations
        $this->actingAs($this->manager)->postJson("/api/roles/{$adminRole->id}/assign-user", [
            'user_id' => $unassigned->id,
        ])->assertStatus(403);

        $this->actingAs($this->manager)->postJson("/api/roles/{$techOpsRole->id}/assign-user", [
            'user_id' => $unassigned->id,
        ])->assertStatus(403);

        // Cannot remove Admin/TechOps from their roles
        $this->actingAs($this->manager)->postJson("/api/roles/{$adminRole->id}/remove-user", [
            'user_id' => $this->admin->id,
        ])->assertStatus(403);

        $this->actingAs($this->manager)->postJson("/api/roles/{$techOpsRole->id}/remove-user", [
            'user_id' => $this->techOps->id,
        ])->assertStatus(403);

        // Cannot reassign a regular user into Admin via remove-user target_role
        $this->actingAs($this->manager)->postJson("/api/roles/{$this->clerkRole->id}/remove-user", [
            'user_id'     => $this->clerk->id,
            'target_role' => 'Admin',
        ])->assertStatus(403);

        // Cannot modify system roles
        $this->actingAs($this->manager)->putJson("/api/roles/{$adminRole->id}", [
            'description' => 'Modified by manager',
        ])->assertStatus(403);

        // Cannot create custom role containing permissions manager does not hold (e.g. system_status)
        $this->actingAs($this->manager)->postJson('/api/roles', [
            'name'        => 'Shadow Superuser',
            'permissions' => [
                'system_status' => ['has_access' => true, 'can_view' => true],
            ],
        ])->assertStatus(403);

        // Cannot update custom role to add unheld permissions (e.g. settings)
        $this->actingAs($this->manager)->putJson("/api/roles/{$this->clerkRole->id}", [
            'permissions' => [
                'settings' => ['has_access' => true, 'can_view' => true, 'can_edit' => true],
            ],
        ])->assertStatus(403);

        // CAN create custom role strictly within own permissions
        $this->actingAs($this->manager)->postJson('/api/roles', [
            'name'        => 'Stock Viewer',
            'permissions' => [
                'inventory' => ['has_access' => true, 'can_view' => true],
            ],
        ])->assertStatus(201);
    }

    /* ─── Permission Override Escalation Guards ────────────── */

    public function test_non_admin_cannot_self_escalate_or_grant_unheld_overrides(): void
    {
        // Self-modification blocked
        $this->actingAs($this->manager)->putJson("/api/users/{$this->manager->id}/permissions", [
            'overrides' => [
                'settings' => ['has_access' => true, 'can_view' => true, 'can_edit' => true],
            ],
        ])->assertStatus(403);

        $this->actingAs($this->manager)->deleteJson("/api/users/{$this->manager->id}/permissions")
            ->assertStatus(403);

        // Privileged targets blocked
        foreach ([$this->admin, $this->techOps] as $target) {
            $this->actingAs($this->manager)->putJson("/api/users/{$target->id}/permissions", [
                'overrides' => [
                    'inventory' => ['has_access' => true, 'can_view' => true],
                ],
            ])->assertStatus(403);

            $this->actingAs($this->manager)->deleteJson("/api/users/{$target->id}/permissions")
                ->assertStatus(403);
        }

        // Cannot grant unheld permission (system_status / settings / pos) to another user
        $this->actingAs($this->manager)->putJson("/api/users/{$this->clerk->id}/permissions", [
            'overrides' => [
                'system_status' => ['has_access' => true, 'can_view' => true],
            ],
        ])->assertStatus(403);

        $this->actingAs($this->manager)->putJson("/api/users/{$this->clerk->id}/permissions", [
            'overrides' => [
                'settings' => ['has_access' => true, 'can_view' => true, 'can_edit' => true],
            ],
        ])->assertStatus(403);

        // CAN grant and reset a permission that manager DOES hold (products: can_view) on a non-privileged user
        $this->actingAs($this->manager)->putJson("/api/users/{$this->clerk->id}/permissions", [
            'overrides' => [
                'products' => ['has_access' => true, 'can_view' => true],
            ],
        ])->assertOk();
        $this->assertTrue($this->clerk->fresh()->hasPermission('products', 'can_view'));

        $this->actingAs($this->manager)->deleteJson("/api/users/{$this->clerk->id}/permissions")
            ->assertOk();
        $this->assertFalse($this->clerk->fresh()->hasPermission('products', 'can_view'));
    }

    public function test_admin_retains_full_authority_over_roles_employees_and_overrides(): void
    {
        $techOpsRole = Role::where('name', 'Technical Operations')->firstOrFail();

        $this->actingAs($this->admin)->putJson("/api/users/{$this->clerk->id}/permissions", [
            'overrides' => [
                'reports' => ['has_access' => true, 'can_view' => true],
            ],
        ])->assertOk();
        $this->assertTrue($this->clerk->fresh()->hasPermission('reports', 'can_view'));

        $this->clerk->update(['role' => '']);
        $this->actingAs($this->admin)->postJson("/api/roles/{$techOpsRole->id}/assign-user", [
            'user_id' => $this->clerk->id,
        ])->assertOk();
        $this->assertSame('Technical Operations', $this->clerk->fresh()->role);
    }

    /* ─── Dynamic RBAC Broadcast Channel Authorization ─────── */

    public function test_broadcast_channels_follow_dynamic_rbac_permissions(): void
    {
        config([
            'broadcasting.default'                   => 'pusher',
            'broadcasting.connections.pusher.key'    => 'test-key',
            'broadcasting.connections.pusher.secret' => 'test-secret',
            'broadcasting.connections.pusher.app_id' => '1',
        ]);
        Broadcast::forgetDrivers();
        require base_path('routes/channels.php');

        $auth = fn (User $user, string $channel) => $this->actingAs($user->fresh())->postJson('/api/broadcasting/auth', [
            'socket_id'    => '12345.67890',
            'channel_name' => "private-{$channel}",
        ]);

        // 1. Custom Inventory Clerk (inventory: can_view only) -> inventory & products OK; transactions/reservations/notifications 403
        $auth($this->clerk, 'inventory')->assertOk();
        $auth($this->clerk, 'products')->assertOk();
        $auth($this->clerk, 'transactions')->assertStatus(403);
        $auth($this->clerk, 'reservations')->assertStatus(403);
        $auth($this->clerk, 'notifications')->assertStatus(403);

        // 2. Custom role with history_logs -> transactions & notifications OK
        $auditorRole = Role::create(['name' => 'Store Auditor', 'is_system' => false]);
        RolePermission::create([
            'role_id' => $auditorRole->id, 'module' => 'history_logs',
            'has_access' => true, 'can_view' => true,
        ]);
        $auditor = User::create([
            'full_name' => 'Store Auditor', 'email' => 'auditor@ztg.com', 'username' => 'auditor_rb',
            'password' => Hash::make('Audit*123'), 'role' => 'Store Auditor',
            'status' => UserStatus::ACTIVE, 'email_verified_at' => now(),
        ]);
        $auth($auditor, 'transactions')->assertOk();
        $auth($auditor, 'notifications')->assertOk();
        $auth($auditor, 'reservations')->assertStatus(403);

        // 3. Technical Operations -> all 5 channels OK
        foreach (['inventory', 'products', 'transactions', 'reservations', 'notifications'] as $ch) {
            $auth($this->techOps, $ch)->assertOk();
        }

        // 4. Admin -> all 5 channels OK
        foreach (['inventory', 'products', 'transactions', 'reservations', 'notifications'] as $ch) {
            $auth($this->admin, $ch)->assertOk();
        }

        // 5. Cashier -> POS/inventory/products/transactions/reservations OK; notifications 403 (security alerts restricted)
        foreach (['inventory', 'products', 'transactions', 'reservations'] as $ch) {
            $auth($this->cashier, $ch)->assertOk();
        }
        $auth($this->cashier, 'notifications')->assertStatus(403);

        // 6. Custom role with zero permissions -> denied on all channels
        Role::create(['name' => 'Zero Access', 'is_system' => false]);
        $zeroUser = User::create([
            'full_name' => 'Zero User', 'email' => 'zero@ztg.com', 'username' => 'zero_rb',
            'password' => Hash::make('Zero*123'), 'role' => 'Zero Access',
            'status' => UserStatus::ACTIVE, 'email_verified_at' => now(),
        ]);
        foreach (['inventory', 'products', 'transactions', 'reservations', 'notifications'] as $ch) {
            $auth($zeroUser, $ch)->assertStatus(403);
        }
    }

    public function test_non_admin_cannot_take_over_toggle_or_relock_higher_privileged_non_admin_accounts(): void
    {
        Mail::fake();

        // Create a higher-privileged custom role (reports + settings) and user
        $financeRole = Role::create([
            'name'        => 'Finance Officer',
            'description' => 'Reports and system settings access',
            'is_system'   => false,
        ]);
        RolePermission::create([
            'role_id'    => $financeRole->id,
            'module'     => 'reports',
            'has_access' => true,
            'can_view'   => true,
        ]);
        $financeUser = User::create([
            'full_name'         => 'Frank Finance',
            'phone_number'      => '09174445555',
            'email'             => 'finance@ztg.com',
            'username'          => 'finance1',
            'password'          => Hash::make('Finance*123'),
            'pin'               => '4321',
            'role'              => 'Finance Officer',
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        // Also test Supervisor (privileged legacy role with security-alert access)
        $supervisor = User::create([
            'full_name'         => 'Sam Supervisor',
            'phone_number'      => '09176667777',
            'email'             => 'supervisor@ztg.com',
            'username'          => 'supervisor1',
            'password'          => Hash::make('Super*123'),
            'pin'               => '8765',
            'role'              => 'Supervisor',
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        // Manager lacks pos/reservations/sales_log (Cashier), reports (Finance Officer), and Supervisor privilege
        foreach ([$this->cashier, $financeUser, $supervisor] as $target) {
            $originalPassword = $target->password;

            // Cannot overwrite password/PIN while keeping target's same role
            $this->actingAs($this->manager)->putJson("/api/employees/{$target->id}", [
                'full_name'    => $target->full_name,
                'phone_number' => $target->phone_number,
                'email'        => $target->email,
                'username'     => $target->username,
                'password'     => 'Takeover*999',
                'pin'          => '0000',
                'role'         => is_object($target->role) ? $target->role->value : $target->role,
                'status'       => 'Active',
            ])->assertStatus(403);

            // Cannot deactivate via toggle
            $this->actingAs($this->manager)->patchJson("/api/employees/{$target->id}/toggle")
                ->assertStatus(403);

            // Cannot revoke tokens / re-lock via resend-verification
            $this->actingAs($this->manager)->postJson("/api/employees/{$target->id}/resend-verification")
                ->assertStatus(403);

            $target->refresh();
            $this->assertSame($originalPassword, $target->password);
            $this->assertSame(UserStatus::ACTIVE, $target->status);
            $this->assertNotNull($target->email_verified_at);
        }

        // Cannot remove Finance Officer from their stronger custom role
        $this->actingAs($this->manager)->postJson("/api/roles/{$financeRole->id}/remove-user", [
            'user_id' => $financeUser->id,
        ])->assertStatus(403);

        // Cannot create a Supervisor account
        $this->actingAs($this->manager)->postJson('/api/employees', [
            'full_name'    => 'Rogue Supervisor',
            'phone_number' => '09178887777',
            'email'        => 'rogue.sup@ztg.com',
            'username'     => 'rogue_sup',
            'role'         => 'Supervisor',
        ])->assertStatus(403);
    }

    public function test_non_admin_cannot_modify_or_delete_higher_privileged_custom_role(): void
    {
        $financeRole = Role::create([
            'name'        => 'Finance Controller',
            'description' => 'Unassigned high-privilege custom role',
            'is_system'   => false,
        ]);
        RolePermission::create([
            'role_id'    => $financeRole->id,
            'module'     => 'settings',
            'has_access' => true,
            'can_view'   => true,
            'can_edit'   => true,
        ]);

        // Manager does not hold 'settings' -> cannot edit or delete Finance Controller role
        $this->actingAs($this->manager)->putJson("/api/roles/{$financeRole->id}", [
            'description' => 'Tampered by lower-privilege manager',
        ])->assertStatus(403);

        $this->actingAs($this->manager)->deleteJson("/api/roles/{$financeRole->id}")
            ->assertStatus(403);

        $this->assertDatabaseHas('roles', ['id' => $financeRole->id, 'name' => 'Finance Controller']);
    }

    public function test_non_admin_cannot_reset_or_edit_overrides_to_restore_unheld_base_permissions(): void
    {
        // Admin temporarily restricts Cashier's base POS/reservations/sales_log access via overrides
        $this->actingAs($this->admin)->putJson("/api/users/{$this->cashier->id}/permissions", [
            'overrides' => [
                'pos'          => ['has_access' => false, 'can_view' => false],
                'reservations' => ['has_access' => false, 'can_view' => false],
                'sales_log'    => ['has_access' => false, 'can_view' => false],
            ],
        ])->assertOk();
        $this->assertFalse($this->cashier->fresh()->hasPermission('pos', 'can_view'));

        // Delegated Manager (who lacks pos/reservations/sales_log) must NOT reset overrides to restore Cashier's base role
        $this->actingAs($this->manager)->deleteJson("/api/users/{$this->cashier->id}/permissions")
            ->assertStatus(403);
        $this->assertFalse($this->cashier->fresh()->hasPermission('pos', 'can_view'));

        // Nor overwrite overrides on a user whose base role holds unheld permissions
        $this->actingAs($this->manager)->putJson("/api/users/{$this->cashier->id}/permissions", [
            'overrides' => [
                'inventory' => ['has_access' => true, 'can_view' => true],
            ],
        ])->assertStatus(403);
    }

    public function test_non_string_role_or_status_returns_422_instead_of_500(): void
    {
        $this->actingAs($this->manager)->postJson('/api/employees', [
            'full_name'    => 'Bad Payload',
            'phone_number' => '09171234567',
            'email'        => 'bad.payload@ztg.com',
            'username'     => 'bad_payload_1',
            'role'         => ['Admin'],
        ])->assertStatus(422)->assertJsonValidationErrors(['role']);

        $this->actingAs($this->manager)->putJson("/api/employees/{$this->clerk->id}", [
            'full_name'    => $this->clerk->full_name,
            'phone_number' => $this->clerk->phone_number,
            'email'        => $this->clerk->email,
            'username'     => $this->clerk->username,
            'role'         => ['Admin'],
            'status'       => ['Inactive'],
        ])->assertStatus(422)->assertJsonValidationErrors(['role', 'status']);
    }
}
