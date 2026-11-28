<?php

namespace Tests\Feature;

use App\Enums\TransactionStatus;
use App\Enums\TransactionType;
use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Product;
use App\Models\Transaction;
use App\Models\TransactionItem;
use App\Models\User;
use App\Services\Reports\ReportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class PendingPoRefundGuardTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $cashier;
    private Product $product;
    private Transaction $pendingPo;
    private TransactionItem $poItem;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::create([
            'full_name'         => 'Admin User',
            'phone_number'      => '09123456789',
            'email'             => 'admin@ztg.com',
            'username'          => 'admin',
            'password'          => Hash::make('Admin*123'),
            'pin'               => '1234',
            'role'              => UserRole::ADMIN,
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        $this->cashier = User::create([
            'full_name'         => 'Cashier User',
            'phone_number'      => '09987654321',
            'email'             => 'cashier@ztg.com',
            'username'          => 'cashier1',
            'password'          => Hash::make('Cashier*123'),
            'pin'               => '5678',
            'role'              => UserRole::CASHIER,
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        $category = Category::create(['name' => 'Engine Parts']);
        $this->product = Product::create([
            'name'        => 'Piston Kit',
            'part_no'     => 'PK-PO-001',
            'category_id' => $category->id,
            'stock'       => 20,
            'alert_limit' => 5,
            'price1'      => 5000.00,
            'price2'      => 5500.00,
            'po_price'    => 5000.00,
            'status'      => 'Active',
        ]);

        $customer = Customer::create(['name' => 'PO Buyer Corp']);
        $this->pendingPo = Transaction::create([
            'si_no'           => 'PO-GUARD-001',
            'date'            => now(),
            'customer_id'     => $customer->id,
            'cashier_id'      => $this->cashier->id,
            'total_qty'       => 5,
            'amount'          => 25000.00,
            'original_amount' => 25000.00,
            'refunded_amount' => 0.00,
            'amount_tendered' => 0.00,
            'payment_method'  => 'P.O. (Pending)',
            'doc_type'        => 'S.I.',
            'status'          => TransactionStatus::PENDING->value,
            'type'            => TransactionType::SALE->value,
        ]);

        $this->poItem = TransactionItem::create([
            'transaction_id' => $this->pendingPo->id,
            'product_id'     => $this->product->id,
            'qty'            => 5,
            'refunded_qty'   => 0,
            'price'          => 5000.00,
            'original_price' => 5000.00,
            'discount'       => 0.00,
            'price_tier'     => 'po',
            'unit'           => 'pc',
        ]);
    }

    public function test_refunding_unpaid_pending_po_is_rejected_and_does_not_corrupt_reports(): void
    {
        $response = $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$this->pendingPo->id}/refund", [
                'items'         => [['item_id' => $this->poItem->id, 'qty' => 1]],
                'reason'        => 'Customer Changed Mind',
                'approver_id'   => $this->admin->id,
                'approval_pin'  => '1234',
                'restore_stock' => true,
                'mark_damaged'  => false,
            ]);

        $response->assertStatus(422)
            ->assertJsonValidationErrors(['transaction']);

        $this->pendingPo->refresh();
        $this->assertSame(TransactionStatus::PENDING, $this->pendingPo->status);
        $this->assertEquals(0.00, (float) $this->pendingPo->refunded_amount);
        $this->assertSame(20, $this->product->fresh()->stock);

        $reports = app(ReportService::class);
        $summary = $reports->getSalesSummary();
        $refundAnalysis = $reports->getRefundVoidAnalysis();

        $this->assertEquals(0.00, (float) $summary['total_revenue']);
        $this->assertSame(0, (int) $summary['transaction_count']);
        $this->assertSame(0, (int) $refundAnalysis['total_refunds']);
        $this->assertEquals(0.00, (float) $refundAnalysis['refund_amount']);
    }

    public function test_returning_unpaid_pending_po_is_rejected(): void
    {
        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$this->pendingPo->id}/return", [
                'items'         => [['item_id' => $this->poItem->id, 'qty' => 2]],
                'reason'        => 'Wrong Item Given',
                'approver_id'   => $this->admin->id,
                'approval_pin'  => '1234',
                'restore_stock' => true,
                'mark_damaged'  => false,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['transaction']);

        $this->assertSame(TransactionStatus::PENDING, $this->pendingPo->fresh()->status);
    }

    public function test_pending_po_can_be_refunded_after_payment_is_collected(): void
    {
        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$this->pendingPo->id}/pay", [
                'admin_id'        => $this->admin->id,
                'admin_pin'       => '1234',
                'payment_method'  => 'Cash',
                'amount_tendered' => 25000.00,
            ])
            ->assertOk();

        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$this->pendingPo->id}/refund", [
                'items'         => [['item_id' => $this->poItem->id, 'qty' => 1]],
                'reason'        => 'Item Damaged / Defective',
                'approver_id'   => $this->admin->id,
                'approval_pin'  => '1234',
                'restore_stock' => false,
                'mark_damaged'  => true,
            ])
            ->assertOk()
            ->assertJsonPath('transaction.status', 'Refund');

        $this->assertEquals(5000.00, (float) $this->pendingPo->fresh()->refunded_amount);
        $this->assertEquals(20000.00, (float) $this->pendingPo->fresh()->amount);
    }
}
