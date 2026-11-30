<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Models\Category;
use App\Models\Checker;
use App\Models\Product;
use App\Models\Transaction;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Verifies dynamic, real-time calculation accuracy across the full POS, P.O., Refund/Return,
 * Void, and Customer Reservation lifecycles via the real HTTP API endpoints:
 *
 *  - Normal sales with item-level and order-level discounts
 *  - Partial refund & sequential partial refunds down to full refund
 *  - Partial return (including mark_damaged = true, restore_stock = false)
 *  - Full refund & full return (stock restoration + zero double deduction)
 *  - Void of completed sale (stock restoration + subsequent refund blocked)
 *  - P.O. lifecycle (Pending excluded -> Pay P.O. enters revenue -> Partial refund & Void on Paid P.O.)
 *  - Cancel P.O. (excluded from revenue & refund amounts, stock restored, subsequent pay blocked)
 *  - Customer Reservations (50% deposit, 100% full, Order Received -> Completed, Cancelled) strictly
 *    excluded from sales revenue, reports, sales logs, and customer logs at every lifecycle stage
 */
class DynamicRevenueCalculationTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $ana;
    private User $ben;
    private Checker $checker;

    private Category $hydraulics;
    private Category $engine;
    private Category $filters;

    private Product $a;
    private Product $b;
    private Product $c;
    private Product $d;

    protected function setUp(): void
    {
        parent::setUp();

        Carbon::setTestNow(Carbon::now('Asia/Manila')->setTime(10, 0, 0));

        $this->admin = User::create([
            'full_name'    => 'Admin Owner',
            'phone_number' => '09123456789',
            'email'        => 'admin@ztg.test',
            'username'     => 'admin',
            'password'     => Hash::make('password'),
            'pin'          => '1234',
            'role'         => UserRole::ADMIN,
            'status'       => UserStatus::ACTIVE,
        ]);

        $this->ana = User::create([
            'full_name'    => 'Ana Cashier',
            'phone_number' => '09111111111',
            'email'        => 'ana@ztg.test',
            'username'     => 'ana',
            'password'     => Hash::make('password'),
            'pin'          => '5678',
            'role'         => UserRole::CASHIER,
            'status'       => UserStatus::ACTIVE,
        ]);

        $this->ben = User::create([
            'full_name'    => 'Ben Cashier',
            'phone_number' => '09222222222',
            'email'        => 'ben@ztg.test',
            'username'     => 'ben',
            'password'     => Hash::make('password'),
            'pin'          => '9012',
            'role'         => UserRole::CASHIER,
            'status'       => UserStatus::ACTIVE,
        ]);

        $this->checker = Checker::create([
            'name'    => 'Carlo Checker',
            'contact' => '09171234567',
            'status'  => 'Active',
        ]);

        $this->hydraulics = Category::create(['name' => 'Hydraulics']);
        $this->engine     = Category::create(['name' => 'Engine']);
        $this->filters    = Category::create(['name' => 'Filters']);

        $this->a = Product::create([
            'name'        => 'Hydraulic Pump A',
            'part_no'     => 'HYD-001',
            'category_id' => $this->hydraulics->id,
            'stock'       => 50,
            'damaged'     => 0,
            'alert_limit' => 2,
            'price1'      => 1000,
            'price2'      => 1200,
            'po_price'    => 1100,
            'status'      => 'Active',
        ]);

        $this->b = Product::create([
            'name'        => 'Engine Gasket B',
            'part_no'     => 'ENG-001',
            'category_id' => $this->engine->id,
            'stock'       => 50,
            'damaged'     => 0,
            'alert_limit' => 2,
            'price1'      => 500,
            'price2'      => 600,
            'po_price'    => 550,
            'status'      => 'Active',
        ]);

        $this->c = Product::create([
            'name'        => 'Oil Filter C',
            'part_no'     => 'FLT-001',
            'category_id' => $this->filters->id,
            'stock'       => 50,
            'damaged'     => 0,
            'alert_limit' => 2,
            'price1'      => 300,
            'price2'      => 350,
            'po_price'    => null,
            'status'      => 'Active',
        ]);

        $this->d = Product::create([
            'name'        => 'Dead Stock Filter D',
            'part_no'     => 'DED-001',
            'category_id' => $this->filters->id,
            'stock'       => 20,
            'damaged'     => 0,
            'alert_limit' => 2,
            'price1'      => 250,
            'price2'      => 300,
            'po_price'    => 280,
            'status'      => 'Active',
        ]);

        // Backdate created_at beyond the 30-day dead-stock threshold
        DB::table('products')->update(['created_at' => now()->subDays(60)]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /* ─── Action Helpers ──────────────────────────────────────────────────────── */

    private function sell(
        User $cashier,
        array $lines,
        string $customerName,
        string $paymentMethod,
        float $orderDiscount = 0,
        float $tendered = 500000
    ): Transaction {
        $payload = [
            'cart'            => $lines,
            'customer_name'   => $customerName,
            'payment_method'  => $paymentMethod,
            'doc_type'        => 'S.I.',
            'amount_tendered' => $paymentMethod === 'P.O. (Pending)' ? null : $tendered,
            'checker_id'      => $this->checker->id,
        ];

        if ($orderDiscount > 0) {
            $payload += [
                'discount_amount' => $orderDiscount,
                'discount_type'   => 'CustomAmount',
            ];
        }

        $id = $this->actingAs($cashier)
            ->postJson('/api/pos/checkout', $payload)
            ->assertCreated()
            ->json('transaction.id');

        return Transaction::with('items')->findOrFail($id);
    }

    private function giveBack(
        Transaction $tx,
        Product $product,
        int $qty,
        string $type,
        bool $restoreStock = true,
        bool $markDamaged = false
    ): Transaction {
        $line = $tx->items()->where('product_id', $product->id)->firstOrFail();

        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$tx->id}/{$type}", [
                'items'         => [['item_id' => $line->id, 'qty' => $qty]],
                'reason'        => $type === 'refund' ? 'Defective / Damaged Item' : 'Wrong Item Dispensed',
                'approver_id'   => $this->admin->id,
                'approval_pin'  => '1234',
                'restore_stock' => $restoreStock,
                'mark_damaged'  => $markDamaged,
            ])
            ->assertOk();

        return $tx->fresh('items');
    }

    private function voidOrCancelPo(
        Transaction $tx,
        string $reason = 'Wrong Transaction / Input Error',
        bool $restoreStock = true
    ): array {
        $response = $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$tx->id}/void", [
                'void_reason'   => $reason,
                'admin_id'      => $this->admin->id,
                'admin_pin'     => '1234',
                'restore_stock' => $restoreStock,
            ])
            ->assertOk();

        return $response->json();
    }

    private function payPo(
        Transaction $tx,
        string $method,
        float $amountTendered,
        ?string $chequeNumber = null
    ): Transaction {
        $payload = [
            'admin_id'        => $this->admin->id,
            'admin_pin'       => '1234',
            'payment_method'  => $method,
            'amount_tendered' => $amountTendered,
        ];
        if ($chequeNumber !== null) {
            $payload['cheque_number'] = $chequeNumber;
        }

        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$tx->id}/pay", $payload)
            ->assertOk();

        return $tx->fresh('items');
    }

    private function createReservation(
        string $customerName,
        ?int $productId,
        string $itemName,
        string $partNo,
        int $qty,
        float $price,
        string $paymentType,
        float $deposit,
        string $paymentMethod = 'Cash'
    ): int {
        return $this->actingAs($this->ana)
            ->postJson('/api/reservations', [
                'items' => [[
                    'product_id' => $productId,
                    'item_name'  => $itemName,
                    'part_no'    => $partNo,
                    'qty'        => $qty,
                    'price'      => $price,
                ]],
                'customer_name'  => $customerName,
                'customer_phone' => '09170000000',
                'pickup_date'    => now()->addDays(3)->format('Y-m-d'),
                'payment_method' => $paymentMethod,
                'payment_type'   => $paymentType,
                'deposit_amount' => $deposit,
            ])
            ->assertCreated()
            ->json('reservation.id');
    }

    private function receiveAndFulfillReservation(int $reservationId, float $balance, string $method = 'Cash'): void
    {
        $this->actingAs($this->admin)
            ->patchJson("/api/reservations/{$reservationId}/status", ['status' => 'Order Received'])
            ->assertOk();

        $this->actingAs($this->ana)
            ->postJson("/api/reservations/{$reservationId}/fulfill", [
                'balance_payment' => $balance,
                'payment_method'  => $method,
                'doc_type'        => 'C.R.',
                'amount_received' => $balance,
            ])
            ->assertOk()
            ->assertJsonPath('reservation.status', 'Completed');
    }

    private function getJsonOk(User $actor, string $url): array
    {
        $json = $this->actingAs($actor)->getJson($url)->assertOk()->json();
        $this->assertArrayNotHasKey('error', $json, "{$url} returned server error payload");

        return $json;
    }

    /* ─── Dynamic Cross-Endpoint Assertion ────────────────────────────────────── */

    /**
     * Assert that every report, sales log, inventory, and customer-log endpoint agrees
     * dynamically with the expected state right after an operation.
     */
    private function assertDynamicState(array $expected, string $context = ''): void
    {
        $today = now('Asia/Manila')->format('Y-m-d');
        $prefix = $context !== '' ? "[{$context}] " : '';
        $strictFloat = $expected['strict_float'] ?? false;

        $expectedRev   = (float) $expected['revenue'];
        $expectedCount = (int) $expected['tx_count'];
        $expectedItems = (int) $expected['items_sold'];
        $expectedAvg   = $expectedCount > 0 ? round($expectedRev / $expectedCount, 2) : 0.0;
        $jsonNum       = static fn (float $v) => abs($v - round($v)) < 1e-9 ? (int) round($v) : $v;

        // 1. Sales Summary (both timeframe=today and explicit start_date/end_date)
        foreach ([
            '/api/reports/sales-summary?timeframe=today',
            "/api/reports/sales-summary?start_date={$today}&end_date={$today}",
        ] as $url) {
            $s = $this->getJsonOk($this->admin, $url);

            if ($strictFloat) {
                $this->assertSame($jsonNum($expectedRev), $s['total_revenue'], "{$prefix}{$url} strict total_revenue");
            } else {
                $this->assertEquals($expectedRev, $s['total_revenue'], "{$prefix}{$url} total_revenue");
            }
            $this->assertSame($expectedCount, $s['transaction_count'], "{$prefix}{$url} transaction_count");
            $this->assertEquals($expectedAvg, $s['average_transaction'], "{$prefix}{$url} average_transaction");
            $this->assertSame($expectedItems, $s['total_items_sold'], "{$prefix}{$url} total_items_sold");

            // Top cashier
            if ($expected['top_cashier'] === null) {
                $this->assertNull($s['top_cashier'], "{$prefix}{$url} top_cashier should be null");
            } else {
                $this->assertNotNull($s['top_cashier'], "{$prefix}{$url} top_cashier");
                $this->assertSame($expected['top_cashier']['id'], $s['top_cashier']['cashier_id'], "{$prefix}{$url} top_cashier id");
                if ($strictFloat) {
                    $this->assertSame($jsonNum((float) $expected['top_cashier']['amount']), $s['top_cashier']['total_sales'], "{$prefix}{$url} strict top_cashier amount");
                } else {
                    $this->assertEquals($expected['top_cashier']['amount'], $s['top_cashier']['total_sales'], "{$prefix}{$url} top_cashier amount");
                }
            }

            // Payment methods breakdown
            $methods = collect($s['revenue_by_payment'])->keyBy('name');
            $this->assertCount(count($expected['payments']), $methods, "{$prefix}{$url} payment method count");
            foreach ($expected['payments'] as $methodName => [$amt, $cnt]) {
                $this->assertTrue($methods->has($methodName), "{$prefix}{$url} missing payment method {$methodName}");
                if ($strictFloat) {
                    $this->assertSame($jsonNum((float) $amt), $methods[$methodName]['amount'], "{$prefix}{$url} strict {$methodName} amount");
                } else {
                    $this->assertEquals($amt, $methods[$methodName]['amount'], "{$prefix}{$url} {$methodName} amount");
                }
                $this->assertSame($cnt, $methods[$methodName]['count'], "{$prefix}{$url} {$methodName} count");
            }
            $this->assertEquals($expectedRev, round($methods->sum('amount'), 2), "{$prefix}{$url} payments sum == total_revenue");

            // Chart series adds up to total_revenue (only timeframe=today uses 24h buckets, range uses weekly)
            if (str_contains($url, 'timeframe=today')) {
                $chartSum = array_sum(array_column($s['last_7_days'], 'revenue'));
                $this->assertEquals($expectedRev, round($chartSum, 2), "{$prefix}{$url} chart revenue sum");
                if ($strictFloat) {
                    $hourBucket = collect($s['last_7_days'])->firstWhere('day', '10 AM');
                    $this->assertNotNull($hourBucket);
                    $this->assertSame($jsonNum($expectedRev), $hourBucket['revenue'], "{$prefix}{$url} strict chart hour bucket");
                }
            }

            // Kept transactions in Sales Report list sum to total_revenue
            $kept = collect($s['transactions'])->filter(
                fn ($t) => $t['status'] === 'Completed' || ($t['is_partial_refund'] ?? false) === true
            );
            $this->assertCount($expectedCount, $kept, "{$prefix}{$url} kept tx rows count");
            $this->assertEquals($expectedRev, round($kept->sum(fn ($t) => (float) $t['amount']), 2), "{$prefix}{$url} kept tx rows sum");
        }

        // 2. Product Performance Report
        $perf = $this->getJsonOk($this->admin, '/api/reports/product-performance?timeframe=today');

        $topSellers = collect($perf['top_sellers'])->keyBy('part_no');
        $revPerProd = collect($perf['revenue_per_product'])->keyBy('part_no');
        $this->assertCount(count($expected['products']), $topSellers, "{$prefix}top_sellers count");
        $this->assertCount(count($expected['products']), $revPerProd, "{$prefix}revenue_per_product count");

        foreach ($expected['products'] as $partNo => $prodExp) {
            $this->assertTrue($topSellers->has($partNo), "{$prefix}top_sellers missing {$partNo}");
            $row = $topSellers[$partNo];
            $this->assertSame($prodExp['qty'], $row['sales_count'], "{$prefix}{$partNo} sales_count");
            $this->assertEquals($prodExp['revenue'], $row['revenue'], "{$prefix}{$partNo} revenue");
            if (isset($prodExp['returns'])) {
                $this->assertSame($prodExp['returns'], $row['returns_count'], "{$prefix}{$partNo} returns_count");
            }
            if (isset($prodExp['refunds'])) {
                $this->assertSame($prodExp['refunds'], $row['refunds_count'], "{$prefix}{$partNo} refunds_count");
            }
            if (isset($prodExp['damaged'])) {
                $this->assertSame($prodExp['damaged'], $row['damaged_count'], "{$prefix}{$partNo} damaged_count");
            }

            $this->assertTrue($revPerProd->has($partNo), "{$prefix}revenue_per_product missing {$partNo}");
            $this->assertEquals($prodExp['revenue'], $revPerProd[$partNo]['revenue'], "{$prefix}{$partNo} revenue_per_product");
        }
        $this->assertEquals($expectedRev, round(array_sum(array_column($perf['top_sellers'], 'revenue')), 2), "{$prefix}top_sellers sum == total_revenue");
        $this->assertEquals($expectedRev, round(array_sum(array_column($perf['revenue_per_product'], 'revenue')), 2), "{$prefix}revenue_per_product sum == total_revenue");

        // Categories
        $categories = collect($perf['top_categories'])->keyBy('name');
        $this->assertCount(count($expected['categories']), $categories, "{$prefix}top_categories count");
        foreach ($expected['categories'] as $catName => $catRev) {
            $this->assertTrue($categories->has($catName), "{$prefix}top_categories missing {$catName}");
            $this->assertEquals($catRev, $categories[$catName]['revenue'], "{$prefix}category {$catName} revenue");
        }
        $this->assertEquals($expectedRev, round($categories->sum('revenue'), 2), "{$prefix}top_categories sum == total_revenue");

        // Store-wide totals & dead stock
        $this->assertSame($expected['totals']['returns'], $perf['totals']['returns_qty'], "{$prefix}totals.returns_qty");
        $this->assertSame($expected['totals']['refunds'], $perf['totals']['refunds_qty'], "{$prefix}totals.refunds_qty");
        $this->assertSame($expected['totals']['damaged'], $perf['totals']['damaged_qty'], "{$prefix}totals.damaged_qty");

        if (isset($expected['dead_stock'])) {
            $actualDead = array_column($perf['dead_stock'], 'part_no');
            sort($actualDead);
            $expectedDead = $expected['dead_stock'];
            sort($expectedDead);
            $this->assertSame($expectedDead, $actualDead, "{$prefix}dead_stock parts");
        }

        // 3. Refund / Void Analysis
        $rv = $this->getJsonOk($this->admin, "/api/reports/refund-void-analysis?start_date={$today}&end_date={$today}");
        $this->assertSame($expected['rv']['total_refunds'], $rv['total_refunds'], "{$prefix}rv.total_refunds");
        $this->assertEquals($expected['rv']['refund_amount'], $rv['refund_amount'], "{$prefix}rv.refund_amount");
        $this->assertSame($expected['rv']['total_voids'], $rv['total_voids'], "{$prefix}rv.total_voids");

        // 4. Admin Sales Log summary (/api/transactions?type=sale,reservation)
        $adminLog = $this->getJsonOk($this->admin, "/api/transactions?type=sale,reservation&date_from={$today}&date_to={$today}");
        $this->assertEquals([
            'sales_count' => $expectedCount,
            'sales_total' => $expectedRev,
            'items_sold'  => $expectedItems,
        ], $adminLog['summary'], "{$prefix}admin sales log summary");

        // 5. Cashier Daily Sales Log summary (per-cashier isolation)
        foreach ($expected['cashier_logs'] as $cashierUserKey => $cashierExp) {
            $cashierUser = $cashierUserKey === 'ana' ? $this->ana : $this->ben;
            $cLog = $this->getJsonOk($cashierUser, "/api/transactions?status=Completed,Paid,Refund,Return,Pending&date_from={$today}&date_to={$today}");
            $this->assertEquals([
                'sales_count' => $cashierExp['tx_count'],
                'sales_total' => $cashierExp['revenue'],
                'items_sold'  => $cashierExp['items_sold'],
            ], $cLog['summary'], "{$prefix}{$cashierUserKey} daily sales log summary");
        }

        // 6. Customer Log
        $custLog = collect($this->getJsonOk($this->admin, '/api/customer-log'))->keyBy('name');
        $this->assertCount(count($expected['customers']), $custLog, "{$prefix}customer-log count");
        foreach ($expected['customers'] as $custName => [$spent, $custTxCount]) {
            $this->assertTrue($custLog->has($custName), "{$prefix}customer-log missing {$custName}");
            if ($strictFloat) {
                $this->assertSame($jsonNum((float) $spent), $custLog[$custName]['total_spent'], "{$prefix}strict {$custName} total_spent");
            } else {
                $this->assertEquals($spent, $custLog[$custName]['total_spent'], "{$prefix}{$custName} total_spent");
            }
            $this->assertSame($custTxCount, $custLog[$custName]['tx_count'], "{$prefix}{$custName} tx_count");
        }
        $this->assertEquals($expectedRev, round($custLog->sum('total_spent'), 2), "{$prefix}customer-log sum == total_revenue");

        // 7. Inventory stock & sales_count
        if (isset($expected['inventory'])) {
            $inv = $this->getJsonOk($this->admin, '/api/inventory?paginate=1&date_filter=today');
            $invRows = collect($inv['products']['data'])->keyBy('part_no');
            foreach ($expected['inventory'] as $partNo => [$expStock, $expSalesCount]) {
                $this->assertTrue($invRows->has($partNo), "{$prefix}inventory missing {$partNo}");
                $this->assertSame($expStock, (int) $invRows[$partNo]['stock'], "{$prefix}inventory {$partNo} stock");
                $this->assertSame($expSalesCount, (int) $invRows[$partNo]['sales_count'], "{$prefix}inventory {$partNo} sales_count");
            }
        }
    }

    /* ─── Test 1: Comprehensive Dynamic Calculation Lifecycle ─────────────────── */

    public function test_dynamic_revenue_updates_accurately_across_all_pos_po_and_reservation_actions(): void
    {
        // Step 0: Empty baseline
        $this->assertDynamicState([
            'revenue'      => 0,
            'tx_count'     => 0,
            'items_sold'   => 0,
            'top_cashier'  => null,
            'payments'     => [],
            'products'     => [],
            'categories'   => [],
            'totals'       => ['returns' => 0, 'refunds' => 0, 'damaged' => 0],
            'dead_stock'   => ['HYD-001', 'ENG-001', 'FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 0, 'refund_amount' => 0, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0]],
            'customers'    => [],
            'inventory'    => ['HYD-001' => [50, 0], 'ENG-001' => [50, 0], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 0: Baseline');

        // Step 1: Normal Cash Sale #1 (Alpha Corp)
        // 2 x A @ 1000 (item_discount 200 -> 1800) + 2 x B @ 500 (1000) = 2800
        $sale1 = $this->sell($this->ana, [
            ['product_id' => $this->a->id, 'qty' => 2, 'price_tier' => 'price1', 'item_discount' => 200],
            ['product_id' => $this->b->id, 'qty' => 2, 'price_tier' => 'price1'],
        ], 'Alpha Corp', 'Cash');
        $this->assertEquals(2800, (float) $sale1->amount);

        $this->assertDynamicState([
            'revenue'      => 2800,
            'tx_count'     => 1,
            'items_sold'   => 4,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 2800],
            'payments'     => ['Cash' => [2800, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 1800, 'returns' => 0, 'refunds' => 0, 'damaged' => 0],
                'ENG-001' => ['qty' => 2, 'revenue' => 1000, 'returns' => 0, 'refunds' => 0, 'damaged' => 0],
            ],
            'categories'   => ['Hydraulics' => 1800, 'Engine' => 1000],
            'totals'       => ['returns' => 0, 'refunds' => 0, 'damaged' => 0],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 0, 'refund_amount' => 0, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 1, 'revenue' => 2800, 'items_sold' => 4]],
            'customers'    => ['Alpha Corp' => [2800, 1]],
            'inventory'    => ['HYD-001' => [48, 2], 'ENG-001' => [48, 2], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 1: Cash Sale #1');

        // Step 2: GCash Sale #2 (Beta Fleet, 4 x B @ 500 = 2000 - order discount 200 = 1800)
        // Then Partial Refund 1 x B (restore_stock=true) -> refunded 450, kept 1350
        $sale2 = $this->sell($this->ana, [
            ['product_id' => $this->b->id, 'qty' => 4, 'price_tier' => 'price1'],
        ], 'Beta Fleet', 'GCash', 200);
        $this->assertEquals(1800, (float) $sale2->amount);

        $this->assertDynamicState([
            'revenue'      => 4600,
            'tx_count'     => 2,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4600],
            'payments'     => ['Cash' => [2800, 1], 'GCash' => [1800, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 1800],
                'ENG-001' => ['qty' => 6, 'revenue' => 2800],
            ],
            'categories'   => ['Engine' => 2800, 'Hydraulics' => 1800],
            'totals'       => ['returns' => 0, 'refunds' => 0, 'damaged' => 0],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 0, 'refund_amount' => 0, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 2, 'revenue' => 4600, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [2800, 1], 'Beta Fleet' => [1800, 1]],
            'inventory'    => ['HYD-001' => [48, 2], 'ENG-001' => [44, 6], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 2a: GCash Sale #2 Checkout');

        $sale2 = $this->giveBack($sale2, $this->b, 1, 'refund', true, false);
        $this->assertEquals(450, (float) $sale2->refunded_amount);
        $this->assertEquals(1350, (float) $sale2->amount);
        $this->assertTrue($sale2->is_partial_refund);

        $this->assertDynamicState([
            'revenue'      => 4150,
            'tx_count'     => 2,
            'items_sold'   => 7,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4150],
            'payments'     => ['Cash' => [2800, 1], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 1800, 'returns' => 0, 'refunds' => 0, 'damaged' => 0],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350, 'returns' => 0, 'refunds' => 1, 'damaged' => 0],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 1800],
            'totals'       => ['returns' => 0, 'refunds' => 1, 'damaged' => 0],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 450, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 2, 'revenue' => 4150, 'items_sold' => 7]],
            'customers'    => ['Alpha Corp' => [2800, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [48, 2], 'ENG-001' => [45, 5], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 2b: Partial Refund 1xB');

        // Step 3: Partial Return on Sale #1 — 1 x A (restore_stock=false, mark_damaged=true)
        // Refunded = 900 (discounted unit price), Sale #1 kept = 1900, A.stock=48, A.damaged=1
        $sale1 = $this->giveBack($sale1, $this->a, 1, 'return', false, true);
        $this->assertEquals(900, (float) $sale1->refunded_amount);
        $this->assertEquals(1900, (float) $sale1->amount);
        $this->assertTrue($sale1->is_partial_refund);

        $this->assertDynamicState([
            'revenue'      => 3250,
            'tx_count'     => 2,
            'items_sold'   => 6,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 3250],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 1, 'revenue' => 900, 'returns' => 1, 'refunds' => 0, 'damaged' => 1],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350, 'returns' => 0, 'refunds' => 1, 'damaged' => 0],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 900],
            'totals'       => ['returns' => 1, 'refunds' => 1, 'damaged' => 1],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 2, 'refund_amount' => 1350, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 2, 'revenue' => 3250, 'items_sold' => 6]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [48, 1], 'ENG-001' => [45, 5], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 3: Partial Return 1xA (Damaged)');

        // Step 4: Full Refund — Sale #3 (Gamma Trucks, 2 x C @ 300 = 600 -> Full Refund 2 x C, restore_stock=true)
        $sale3 = $this->sell($this->ana, [
            ['product_id' => $this->c->id, 'qty' => 2, 'price_tier' => 'price1'],
        ], 'Gamma Trucks', 'Cash');

        $this->assertDynamicState([
            'revenue'      => 3850,
            'tx_count'     => 3,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 3850],
            'payments'     => ['Cash' => [2500, 2], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 1, 'revenue' => 900],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
                'FLT-001' => ['qty' => 2, 'revenue' => 600],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 900, 'Filters' => 600],
            'totals'       => ['returns' => 1, 'refunds' => 1, 'damaged' => 1],
            'dead_stock'   => ['DED-001'],
            'rv'           => ['total_refunds' => 2, 'refund_amount' => 1350, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 3850, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1], 'Gamma Trucks' => [600, 1]],
            'inventory'    => ['HYD-001' => [48, 1], 'ENG-001' => [45, 5], 'FLT-001' => [48, 2], 'DED-001' => [20, 0]],
        ], 'Step 4a: Sale #3 Checkout');

        $sale3 = $this->giveBack($sale3, $this->c, 2, 'refund', true, false);
        $this->assertFalse($sale3->is_partial_refund);
        $this->assertEquals(0, (float) $sale3->amount);
        $this->assertEquals(600, (float) $sale3->refunded_amount);

        $this->assertDynamicState([
            'revenue'      => 3250,
            'tx_count'     => 2,
            'items_sold'   => 6,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 3250],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 1, 'revenue' => 900, 'returns' => 1, 'refunds' => 0, 'damaged' => 1],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350, 'returns' => 0, 'refunds' => 1, 'damaged' => 0],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 900],
            'totals'       => ['returns' => 1, 'refunds' => 3, 'damaged' => 1],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 3, 'refund_amount' => 1950, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 2, 'revenue' => 3250, 'items_sold' => 6]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [48, 1], 'ENG-001' => [45, 5], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 4b: Full Refund Sale #3 (No Double Deduction)');

        // Step 5: Full Return — Sale #4 (Delta Heavy, Bank, 1 x A @ 1000 -> Full Return 1 x A, restore_stock=true)
        $sale4 = $this->sell($this->ana, [
            ['product_id' => $this->a->id, 'qty' => 1, 'price_tier' => 'price1'],
        ], 'Delta Heavy', 'Bank');

        $this->assertDynamicState([
            'revenue'      => 4250,
            'tx_count'     => 3,
            'items_sold'   => 7,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4250],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1], 'Bank' => [1000, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 1900],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 1900],
            'totals'       => ['returns' => 1, 'refunds' => 3, 'damaged' => 1],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 3, 'refund_amount' => 1950, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 4250, 'items_sold' => 7]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1], 'Delta Heavy' => [1000, 1]],
            'inventory'    => ['HYD-001' => [47, 2], 'ENG-001' => [45, 5], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 5a: Sale #4 Checkout');

        $sale4 = $this->giveBack($sale4, $this->a, 1, 'return', true, false);
        $this->assertFalse($sale4->is_partial_refund);
        $this->assertEquals(0, (float) $sale4->amount);
        $this->assertEquals(1000, (float) $sale4->refunded_amount);

        $this->assertDynamicState([
            'revenue'      => 3250,
            'tx_count'     => 2,
            'items_sold'   => 6,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 3250],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 1, 'revenue' => 900, 'returns' => 2, 'refunds' => 0, 'damaged' => 1],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350, 'returns' => 0, 'refunds' => 1, 'damaged' => 0],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 900],
            'totals'       => ['returns' => 2, 'refunds' => 3, 'damaged' => 1],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 4, 'refund_amount' => 2950, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 2, 'revenue' => 3250, 'items_sold' => 6]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [48, 1], 'ENG-001' => [45, 5], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 5b: Full Return Sale #4');

        // Step 6: Void Completed Sale — Sale #5 (Epsilon Parts, Cash, 2 x B @ 500, order discount 100 = 900 -> Void)
        $sale5 = $this->sell($this->ana, [
            ['product_id' => $this->b->id, 'qty' => 2, 'price_tier' => 'price1'],
        ], 'Epsilon Parts', 'Cash', 100);

        $this->assertDynamicState([
            'revenue'      => 4150,
            'tx_count'     => 3,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4150],
            'payments'     => ['Cash' => [2800, 2], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 1, 'revenue' => 900],
                'ENG-001' => ['qty' => 7, 'revenue' => 3250],
            ],
            'categories'   => ['Engine' => 3250, 'Hydraulics' => 900],
            'totals'       => ['returns' => 2, 'refunds' => 3, 'damaged' => 1],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 4, 'refund_amount' => 2950, 'total_voids' => 0],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 4150, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1], 'Epsilon Parts' => [900, 1]],
            'inventory'    => ['HYD-001' => [48, 1], 'ENG-001' => [43, 7], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 6a: Sale #5 Checkout');

        $voidJson = $this->voidOrCancelPo($sale5, 'Wrong Transaction / Input Error', true);
        $this->assertSame('Transaction voided successfully.', $voidJson['message']);
        $sale5->refresh();
        $this->assertEquals(0, (float) $sale5->amount);
        $this->assertEquals(900, (float) $sale5->original_amount);
        $this->assertEquals(900, (float) $sale5->refunded_amount);

        // Refunding a voided sale must be rejected
        $sale5Line = $sale5->items->first();
        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$sale5->id}/refund", [
                'items'         => [['item_id' => $sale5Line->id, 'qty' => 1]],
                'reason'        => 'Attempt after void',
                'approver_id'   => $this->admin->id,
                'approval_pin'  => '1234',
                'restore_stock' => true,
                'mark_damaged'  => false,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['transaction']);

        $this->assertDynamicState([
            'revenue'      => 3250,
            'tx_count'     => 2,
            'items_sold'   => 6,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 3250],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 1, 'revenue' => 900, 'returns' => 2, 'refunds' => 0, 'damaged' => 1],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350, 'returns' => 0, 'refunds' => 1, 'damaged' => 0],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 900],
            'totals'       => ['returns' => 2, 'refunds' => 3, 'damaged' => 1],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 4, 'refund_amount' => 2950, 'total_voids' => 1],
            'cashier_logs' => ['ana' => ['tx_count' => 2, 'revenue' => 3250, 'items_sold' => 6]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [48, 1], 'ENG-001' => [45, 5], 'FLT-001' => [50, 0], 'DED-001' => [20, 0]],
        ], 'Step 6b: Void Sale #5');

        // Step 7: P.O. Lifecycle (Pending excluded -> Pay P.O. enters revenue -> Partial Refund on Paid P.O.)
        // 7a. Create Pending P.O. #1 (Zeta Logistics): 2 x A @ po_price 1100 (2200) + 1 x C @ typed po_price 320 = 2520
        $po1 = $this->sell($this->ana, [
            ['product_id' => $this->a->id, 'qty' => 2, 'price_tier' => 'po'],
            ['product_id' => $this->c->id, 'qty' => 1, 'price_tier' => 'po', 'po_price' => 320],
        ], 'Zeta Logistics', 'P.O. (Pending)');
        $this->assertEquals(2520, (float) $po1->amount);

        // Pending P.O. cannot be refunded or returned before payment
        $po1LineA = $po1->items->firstWhere('product_id', $this->a->id);
        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$po1->id}/refund", [
                'items'         => [['item_id' => $po1LineA->id, 'qty' => 1]],
                'reason'        => 'Unpaid check',
                'approver_id'   => $this->admin->id,
                'approval_pin'  => '1234',
                'restore_stock' => true,
                'mark_damaged'  => false,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['transaction']);

        $this->assertDynamicState([
            'revenue'      => 3250,
            'tx_count'     => 2,
            'items_sold'   => 6,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 3250],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 1, 'revenue' => 900],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 900],
            'totals'       => ['returns' => 2, 'refunds' => 3, 'damaged' => 1],
            'dead_stock'   => ['FLT-001', 'DED-001'],
            'rv'           => ['total_refunds' => 4, 'refund_amount' => 2950, 'total_voids' => 1],
            'cashier_logs' => ['ana' => ['tx_count' => 2, 'revenue' => 3250, 'items_sold' => 6]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [46, 1], 'ENG-001' => [45, 5], 'FLT-001' => [49, 0], 'DED-001' => [20, 0]],
        ], 'Step 7a: Pending P.O. #1 (Excluded from Revenue)');

        // 7b. Pay P.O. #1 via Cheque
        $po1 = $this->payPo($po1, 'Cheque', 2520, 'CHK-1001');

        $this->assertDynamicState([
            'revenue'      => 5770,
            'tx_count'     => 3,
            'items_sold'   => 9,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 5770],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1], 'Cheque' => [2520, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 3, 'revenue' => 3100],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
                'FLT-001' => ['qty' => 1, 'revenue' => 320],
            ],
            'categories'   => ['Hydraulics' => 3100, 'Engine' => 2350, 'Filters' => 320],
            'totals'       => ['returns' => 2, 'refunds' => 3, 'damaged' => 1],
            'dead_stock'   => ['DED-001'],
            'rv'           => ['total_refunds' => 4, 'refund_amount' => 2950, 'total_voids' => 1],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 5770, 'items_sold' => 9]],
            'customers'    => ['Zeta Logistics' => [2520, 1], 'Alpha Corp' => [1900, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [46, 3], 'ENG-001' => [45, 5], 'FLT-001' => [49, 1], 'DED-001' => [20, 0]],
        ], 'Step 7b: Paid P.O. #1 (Dynamic Revenue Entry)');

        // 7c. Partial Refund on Paid P.O. #1 — Refund 1 x A (at P.O. price 1100, restore_stock=true)
        $po1 = $this->giveBack($po1, $this->a, 1, 'refund', true, false);
        $this->assertEquals(1100, (float) $po1->refunded_amount);
        $this->assertEquals(1420, (float) $po1->amount);

        $this->assertDynamicState([
            'revenue'      => 4670,
            'tx_count'     => 3,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4670],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1], 'Cheque' => [1420, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 2000, 'returns' => 2, 'refunds' => 1, 'damaged' => 1],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350, 'returns' => 0, 'refunds' => 1, 'damaged' => 0],
                'FLT-001' => ['qty' => 1, 'revenue' => 320, 'returns' => 0, 'refunds' => 2, 'damaged' => 0],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 2000, 'Filters' => 320],
            'totals'       => ['returns' => 2, 'refunds' => 4, 'damaged' => 1],
            'dead_stock'   => ['DED-001'],
            'rv'           => ['total_refunds' => 5, 'refund_amount' => 4050, 'total_voids' => 1],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 4670, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Zeta Logistics' => [1420, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [47, 2], 'ENG-001' => [45, 5], 'FLT-001' => [49, 1], 'DED-001' => [20, 0]],
        ], 'Step 7c: Partial Refund on Paid P.O. #1');

        // Step 8: Cancel P.O. #2 (Eta Builders: 3 x B @ po_price 550 = 1650 -> Cancel P.O.)
        $po2 = $this->sell($this->ana, [
            ['product_id' => $this->b->id, 'qty' => 3, 'price_tier' => 'po'],
        ], 'Eta Builders', 'P.O. (Pending)');
        $this->assertEquals(1650, (float) $po2->amount);

        $this->assertDynamicState([
            'revenue'      => 4670,
            'tx_count'     => 3,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4670],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1], 'Cheque' => [1420, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 2000],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
                'FLT-001' => ['qty' => 1, 'revenue' => 320],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 2000, 'Filters' => 320],
            'totals'       => ['returns' => 2, 'refunds' => 4, 'damaged' => 1],
            'dead_stock'   => ['DED-001'],
            'rv'           => ['total_refunds' => 5, 'refund_amount' => 4050, 'total_voids' => 1],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 4670, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Zeta Logistics' => [1420, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [47, 2], 'ENG-001' => [42, 5], 'FLT-001' => [49, 1], 'DED-001' => [20, 0]],
        ], 'Step 8a: Pending P.O. #2 Created');

        $cancelPoJson = $this->voidOrCancelPo($po2, 'Customer Cancelled the Order', true);
        $this->assertSame('P.O. cancelled successfully.', $cancelPoJson['message']);
        $this->assertDatabaseHas('activity_logs', ['action' => 'cancel_po']);

        // Cancelled P.O. can no longer be paid
        $this->actingAs($this->admin)
            ->postJson("/api/transactions/{$po2->id}/pay", [
                'admin_id'        => $this->admin->id,
                'admin_pin'       => '1234',
                'payment_method'  => 'Cash',
                'amount_tendered' => 1650,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['transaction']);

        $this->assertDynamicState([
            'revenue'      => 4670,
            'tx_count'     => 3,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4670],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1], 'Cheque' => [1420, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 2000],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
                'FLT-001' => ['qty' => 1, 'revenue' => 320],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 2000, 'Filters' => 320],
            'totals'       => ['returns' => 2, 'refunds' => 4, 'damaged' => 1],
            'dead_stock'   => ['DED-001'],
            'rv'           => ['total_refunds' => 5, 'refund_amount' => 4050, 'total_voids' => 2],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 4670, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Zeta Logistics' => [1420, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [47, 2], 'ENG-001' => [45, 5], 'FLT-001' => [49, 1], 'DED-001' => [20, 0]],
        ], 'Step 8b: Cancel P.O. #2');

        // Step 9: Customer Reservations (Strictly NOT Part of Sales Revenue)
        $txCountBeforeReservations = Transaction::count();
        $this->assertSame(7, $txCountBeforeReservations);

        $res1 = $this->createReservation('Theta Mining', null, 'China Pump X', 'CN-001', 2, 4000, 'deposit50', 4000, 'Cash');
        $res2 = $this->createReservation('Iota Construction', null, 'China Valve Y', 'CN-002', 1, 3500, 'full', 3500, 'GCash');
        $res3 = $this->createReservation('Kappa Transport', null, 'China Seal Z', 'CN-003', 1, 2000, 'deposit50', 1000, 'Cash');
        $res4 = $this->createReservation('Lambda Parts', $this->d->id, 'Dead Stock Filter D', 'DED-001', 2, 250, 'deposit50', 250, 'Cash');

        // Creating reservations creates ZERO transaction rows, leaves D stock untouched, and leaves revenue unchanged
        $this->assertSame($txCountBeforeReservations, Transaction::count());
        $this->assertDynamicState([
            'revenue'      => 4670,
            'tx_count'     => 3,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4670],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1], 'Cheque' => [1420, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 2000],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
                'FLT-001' => ['qty' => 1, 'revenue' => 320],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 2000, 'Filters' => 320],
            'totals'       => ['returns' => 2, 'refunds' => 4, 'damaged' => 1],
            'dead_stock'   => ['DED-001'],
            'rv'           => ['total_refunds' => 5, 'refund_amount' => 4050, 'total_voids' => 2],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 4670, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Zeta Logistics' => [1420, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [47, 2], 'ENG-001' => [45, 5], 'FLT-001' => [49, 1], 'DED-001' => [20, 0]],
        ], 'Step 9a: Reservations Created (Not Revenue)');

        // Fulfill #1, #2, #4 and Cancel #3
        $this->receiveAndFulfillReservation($res1, 4000, 'Cash');
        $this->receiveAndFulfillReservation($res2, 0, 'GCash');
        $this->receiveAndFulfillReservation($res4, 250, 'Cash');
        $this->actingAs($this->ana)
            ->postJson("/api/reservations/{$res3}/cancel", ['reason' => 'Customer changed mind'])
            ->assertOk();

        // Fulfilling & cancelling reservations STILL creates ZERO transaction rows and leaves revenue untouched,
        // while inventory-linked reservation #4 deducted D's stock (20 -> 18) without counting as a sale
        $this->assertSame($txCountBeforeReservations, Transaction::count());
        $this->assertDynamicState([
            'revenue'      => 4670,
            'tx_count'     => 3,
            'items_sold'   => 8,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 4670],
            'payments'     => ['Cash' => [1900, 1], 'GCash' => [1350, 1], 'Cheque' => [1420, 1]],
            'products'     => [
                'HYD-001' => ['qty' => 2, 'revenue' => 2000],
                'ENG-001' => ['qty' => 5, 'revenue' => 2350],
                'FLT-001' => ['qty' => 1, 'revenue' => 320],
            ],
            'categories'   => ['Engine' => 2350, 'Hydraulics' => 2000, 'Filters' => 320],
            'totals'       => ['returns' => 2, 'refunds' => 4, 'damaged' => 1],
            'dead_stock'   => ['DED-001'],
            'rv'           => ['total_refunds' => 5, 'refund_amount' => 4050, 'total_voids' => 2],
            'cashier_logs' => ['ana' => ['tx_count' => 3, 'revenue' => 4670, 'items_sold' => 8]],
            'customers'    => ['Alpha Corp' => [1900, 1], 'Zeta Logistics' => [1420, 1], 'Beta Fleet' => [1350, 1]],
            'inventory'    => ['HYD-001' => [47, 2], 'ENG-001' => [45, 5], 'FLT-001' => [49, 1], 'DED-001' => [18, 0]],
        ], 'Step 9b: Reservations Fulfilled & Cancelled (Still Not Revenue)');

        // Verify reservations live in their own module endpoints
        $completedTab = collect($this->getJsonOk($this->admin, '/api/reservations?status=Completed')['data']);
        $this->assertCount(3, $completedTab);
        $this->assertEquals(12000, $completedTab->sum(fn ($r) => (float) $r['total']));

        $cancelledTab = collect($this->getJsonOk($this->admin, '/api/reservations?status=Cancelled')['data']);
        $this->assertCount(1, $cancelledTab);
        $this->assertSame($res3, $cancelledTab->first()['id']);
    }

    /* ─── Test 2: Centavo Precision, Sequential Partial-to-Full Refunds & Multi-Cashier ── */

    public function test_centavo_precision_sequential_partial_to_full_refunds_paid_po_void_and_multi_cashier_dynamics(): void
    {
        $p1 = Product::create([
            'name'        => 'Precision Part 1',
            'part_no'     => 'PRC-001',
            'category_id' => $this->hydraulics->id,
            'stock'       => 30,
            'damaged'     => 0,
            'alert_limit' => 2,
            'price1'      => 333.33,
            'po_price'    => 350.25,
            'status'      => 'Active',
        ]);
        $p2 = Product::create([
            'name'        => 'Precision Part 2',
            'part_no'     => 'PRC-002',
            'category_id' => $this->engine->id,
            'stock'       => 30,
            'damaged'     => 0,
            'alert_limit' => 2,
            'price1'      => 100.10,
            'status'      => 'Active',
        ]);
        $p3 = Product::create([
            'name'        => 'Precision Part 3',
            'part_no'     => 'PRC-003',
            'category_id' => $this->filters->id,
            'stock'       => 30,
            'damaged'     => 0,
            'alert_limit' => 2,
            'price1'      => 200.20,
            'status'      => 'Active',
        ]);
        DB::table('products')->update(['created_at' => now()->subDays(60)]);

        // 1. Ana Sale 1: 3 x P1 @ 333.33 = 999.99, order discount 100.00 -> 899.99
        $anaSale1 = $this->sell($this->ana, [
            ['product_id' => $p1->id, 'qty' => 3, 'price_tier' => 'price1'],
        ], 'Precision Buyer 1', 'Cash', 100.00);
        $this->assertEquals(899.99, (float) $anaSale1->amount);

        // Sequential partial refund #1 (1 unit -> 300.00 refunded, 599.99 kept)
        $anaSale1 = $this->giveBack($anaSale1, $p1, 1, 'refund', true, false);
        $this->assertEquals(300.00, (float) $anaSale1->refunded_amount);
        $this->assertEquals(599.99, (float) $anaSale1->amount);
        $this->assertTrue($anaSale1->is_partial_refund);

        $this->assertDynamicState([
            'revenue'      => 599.99,
            'tx_count'     => 1,
            'items_sold'   => 2,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 599.99],
            'payments'     => ['Cash' => [599.99, 1]],
            'products'     => ['PRC-001' => ['qty' => 2, 'revenue' => 599.99]],
            'categories'   => ['Hydraulics' => 599.99],
            'totals'       => ['returns' => 0, 'refunds' => 1, 'damaged' => 0],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 300.00, 'total_voids' => 0],
            'cashier_logs' => [
                'ana' => ['tx_count' => 1, 'revenue' => 599.99, 'items_sold' => 2],
                'ben' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0],
            ],
            'customers'    => ['Precision Buyer 1' => [599.99, 1]],
            'strict_float' => true,
        ], 'Centavo Step 1: Partial Refund 1 of 3');

        // Sequential partial refund #2 (1 unit -> 600.00 refunded, 299.99 kept)
        $anaSale1 = $this->giveBack($anaSale1, $p1, 1, 'refund', true, false);
        $this->assertEquals(600.00, (float) $anaSale1->refunded_amount);
        $this->assertEquals(299.99, (float) $anaSale1->amount);
        $this->assertTrue($anaSale1->is_partial_refund);

        $this->assertDynamicState([
            'revenue'      => 299.99,
            'tx_count'     => 1,
            'items_sold'   => 1,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 299.99],
            'payments'     => ['Cash' => [299.99, 1]],
            'products'     => ['PRC-001' => ['qty' => 1, 'revenue' => 299.99]],
            'categories'   => ['Hydraulics' => 299.99],
            'totals'       => ['returns' => 0, 'refunds' => 2, 'damaged' => 0],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 600.00, 'total_voids' => 0],
            'cashier_logs' => [
                'ana' => ['tx_count' => 1, 'revenue' => 299.99, 'items_sold' => 1],
                'ben' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0],
            ],
            'customers'    => ['Precision Buyer 1' => [299.99, 1]],
            'strict_float' => true,
        ], 'Centavo Step 2: Partial Refund 2 of 3');

        // Sequential partial refund #3 (final 1 unit -> 899.99 refunded, 0.00 kept -> now FULL refund)
        $anaSale1 = $this->giveBack($anaSale1, $p1, 1, 'refund', true, false);
        $this->assertEquals(899.99, (float) $anaSale1->refunded_amount);
        $this->assertEquals(0.00, (float) $anaSale1->amount);
        $this->assertFalse($anaSale1->is_partial_refund);

        $this->assertDynamicState([
            'revenue'      => 0.0,
            'tx_count'     => 0,
            'items_sold'   => 0,
            'top_cashier'  => null,
            'payments'     => [],
            'products'     => [],
            'categories'   => [],
            'totals'       => ['returns' => 0, 'refunds' => 3, 'damaged' => 0],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 899.99, 'total_voids' => 0],
            'cashier_logs' => [
                'ana' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0],
                'ben' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0],
            ],
            'customers'    => [],
            'strict_float' => true,
        ], 'Centavo Step 3: Final Partial Refund -> Full Refund');

        // 2. IEEE-754 float trap test: 100.10 + 200.20 == 300.30 (NOT 300.29999999999995)
        $this->sell($this->ana, [['product_id' => $p2->id, 'qty' => 1, 'price_tier' => 'price1']], 'Float Buyer', 'Cash');
        $this->sell($this->ana, [['product_id' => $p3->id, 'qty' => 1, 'price_tier' => 'price1']], 'Float Buyer', 'Cash');

        $this->assertDynamicState([
            'revenue'      => 300.30,
            'tx_count'     => 2,
            'items_sold'   => 2,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 300.30],
            'payments'     => ['Cash' => [300.30, 2]],
            'products'     => [
                'PRC-002' => ['qty' => 1, 'revenue' => 100.10],
                'PRC-003' => ['qty' => 1, 'revenue' => 200.20],
            ],
            'categories'   => ['Filters' => 200.20, 'Engine' => 100.10],
            'totals'       => ['returns' => 0, 'refunds' => 3, 'damaged' => 0],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 899.99, 'total_voids' => 0],
            'cashier_logs' => [
                'ana' => ['tx_count' => 2, 'revenue' => 300.30, 'items_sold' => 2],
                'ben' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0],
            ],
            'customers'    => ['Float Buyer' => [300.30, 2]],
            'strict_float' => true,
        ], 'Centavo Step 4: IEEE-754 Float Sum Check (100.10 + 200.20)');

        // 3. Multi-cashier + Paid P.O. with order discount -> Void Paid P.O.
        // Ben creates Pending P.O.: 2 x P1 @ po_price 350.25 (700.50) - 50.50 order discount = 650.00
        $benPo = $this->sell($this->ben, [
            ['product_id' => $p1->id, 'qty' => 2, 'price_tier' => 'po'],
        ], 'Ben PO Client', 'P.O. (Pending)', 50.50);
        $this->assertEquals(650.00, (float) $benPo->amount);
        $this->assertSame(28, (int) $p1->fresh()->stock);

        // While Pending: Ana remains top_cashier at 300.30, Ben's log shows 0
        $this->assertDynamicState([
            'revenue'      => 300.30,
            'tx_count'     => 2,
            'items_sold'   => 2,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 300.30],
            'payments'     => ['Cash' => [300.30, 2]],
            'products'     => [
                'PRC-002' => ['qty' => 1, 'revenue' => 100.10],
                'PRC-003' => ['qty' => 1, 'revenue' => 200.20],
            ],
            'categories'   => ['Filters' => 200.20, 'Engine' => 100.10],
            'totals'       => ['returns' => 0, 'refunds' => 3, 'damaged' => 0],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 899.99, 'total_voids' => 0],
            'cashier_logs' => [
                'ana' => ['tx_count' => 2, 'revenue' => 300.30, 'items_sold' => 2],
                'ben' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0],
            ],
            'customers'    => ['Float Buyer' => [300.30, 2]],
            'strict_float' => true,
        ], 'Centavo Step 5a: Ben Pending P.O. Excluded');

        // Pay Ben's P.O. via Bank -> top_cashier switches dynamically to Ben (650.00), total = 950.30
        $benPo = $this->payPo($benPo, 'Bank', 650.00);

        $this->assertDynamicState([
            'revenue'      => 950.30,
            'tx_count'     => 3,
            'items_sold'   => 4,
            'top_cashier'  => ['id' => $this->ben->id, 'amount' => 650.00],
            'payments'     => ['Bank' => [650.00, 1], 'Cash' => [300.30, 2]],
            'products'     => [
                'PRC-001' => ['qty' => 2, 'revenue' => 650.00],
                'PRC-002' => ['qty' => 1, 'revenue' => 100.10],
                'PRC-003' => ['qty' => 1, 'revenue' => 200.20],
            ],
            'categories'   => ['Hydraulics' => 650.00, 'Filters' => 200.20, 'Engine' => 100.10],
            'totals'       => ['returns' => 0, 'refunds' => 3, 'damaged' => 0],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 899.99, 'total_voids' => 0],
            'cashier_logs' => [
                'ana' => ['tx_count' => 2, 'revenue' => 300.30, 'items_sold' => 2],
                'ben' => ['tx_count' => 1, 'revenue' => 650.00, 'items_sold' => 2],
            ],
            'customers'    => ['Ben PO Client' => [650.00, 1], 'Float Buyer' => [300.30, 2]],
            'strict_float' => true,
        ], 'Centavo Step 5b: Ben Paid P.O. Switches Top Cashier');

        // Void Ben's Paid P.O. (restore_stock=true) -> top_cashier flips back to Ana, stock restored to 30
        $this->voidOrCancelPo($benPo, 'Price Discrepancy', true);
        $this->assertSame(30, (int) $p1->fresh()->stock);

        $this->assertDynamicState([
            'revenue'      => 300.30,
            'tx_count'     => 2,
            'items_sold'   => 2,
            'top_cashier'  => ['id' => $this->ana->id, 'amount' => 300.30],
            'payments'     => ['Cash' => [300.30, 2]],
            'products'     => [
                'PRC-002' => ['qty' => 1, 'revenue' => 100.10],
                'PRC-003' => ['qty' => 1, 'revenue' => 200.20],
            ],
            'categories'   => ['Filters' => 200.20, 'Engine' => 100.10],
            'totals'       => ['returns' => 0, 'refunds' => 3, 'damaged' => 0],
            'rv'           => ['total_refunds' => 1, 'refund_amount' => 899.99, 'total_voids' => 1],
            'cashier_logs' => [
                'ana' => ['tx_count' => 2, 'revenue' => 300.30, 'items_sold' => 2],
                'ben' => ['tx_count' => 0, 'revenue' => 0, 'items_sold' => 0],
            ],
            'customers'    => ['Float Buyer' => [300.30, 2]],
            'strict_float' => true,
        ], 'Centavo Step 5c: Void Ben Paid P.O. Flips Top Cashier Back');
    }
}
