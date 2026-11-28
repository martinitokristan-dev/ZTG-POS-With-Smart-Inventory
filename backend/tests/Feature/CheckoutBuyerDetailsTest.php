<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Enums\UserStatus;
use App\Models\Category;
use App\Models\Checker;
use App\Models\Customer;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class CheckoutBuyerDetailsTest extends TestCase
{
    use RefreshDatabase;

    private User $cashier;
    private Product $product;
    private Checker $checker;

    protected function setUp(): void
    {
        parent::setUp();

        $this->cashier = User::create([
            'full_name'         => 'Jane Cashier',
            'phone_number'      => '09987654321',
            'email'             => 'cashier@ztg.com',
            'username'          => 'cashier1',
            'password'          => Hash::make('Cashier*123'),
            'pin'               => '5678',
            'role'              => UserRole::CASHIER,
            'status'            => UserStatus::ACTIVE,
            'email_verified_at' => now(),
        ]);

        $category = Category::create(['name' => 'Hydraulics']);
        $this->product = Product::create([
            'name'        => 'Hydraulic Pump',
            'part_no'     => 'HP-TIN-001',
            'category_id' => $category->id,
            'stock'       => 50,
            'alert_limit' => 5,
            'price1'      => 1000.00,
            'price2'      => 1200.00,
            'status'      => 'Active',
        ]);

        $this->checker = Checker::create([
            'name'    => 'Main Checker',
            'contact' => '09170000001',
            'status'  => 'Active',
        ]);
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'cart'            => [['product_id' => $this->product->id, 'qty' => 1, 'price_tier' => 'price1']],
            'customer_name'   => 'ABC Heavy Builders Corp.',
            'customer_phone'  => '09171234567',
            'customer_tin'    => '123-456-789-000',
            'customer_address'=> 'J.C. Aquino Ave., Butuan City',
            'payment_method'  => 'Cash',
            'doc_type'        => 'S.I.',
            'amount_tendered' => 1000.00,
            'checker_id'      => $this->checker->id,
        ], $overrides);
    }

    public function test_named_customer_checkout_persists_and_returns_tin_and_address(): void
    {
        $response = $this->actingAs($this->cashier)
            ->postJson('/api/pos/checkout', $this->payload());

        $response->assertCreated()
            ->assertJsonPath('transaction.customer.name', 'ABC Heavy Builders Corp.')
            ->assertJsonPath('transaction.customer.tin', '123-456-789-000')
            ->assertJsonPath('transaction.customer.address', 'J.C. Aquino Ave., Butuan City');

        $this->assertDatabaseHas('customers', [
            'name'    => 'ABC Heavy Builders Corp.',
            'tin'     => '123-456-789-000',
            'address' => 'J.C. Aquino Ave., Butuan City',
        ]);
    }

    public function test_named_customer_repeat_checkout_updates_and_preserves_tin_and_address(): void
    {
        // Initial checkout without TIN/address
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_tin'     => null,
            'customer_address' => null,
        ]))->assertCreated();

        // Second checkout supplies TIN & address for the same customer
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_tin'     => '999-888-777-001',
            'customer_address' => 'Taguibo, Butuan City',
        ]))->assertCreated()
            ->assertJsonPath('transaction.customer.tin', '999-888-777-001')
            ->assertJsonPath('transaction.customer.address', 'Taguibo, Butuan City');

        // Third checkout omits TIN/address -> saved values are preserved, no duplicate customer row
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_tin'     => '',
            'customer_address' => '',
        ]))->assertCreated()
            ->assertJsonPath('transaction.customer.tin', '999-888-777-001')
            ->assertJsonPath('transaction.customer.address', 'Taguibo, Butuan City');

        $this->assertSame(1, Customer::where('name', 'ABC Heavy Builders Corp.')->count());
    }

    public function test_walk_in_customer_with_tin_and_address_does_not_pollute_future_walk_ins(): void
    {
        // 1. Walk-in buyer provides TIN & address for BIR Sales Invoice
        $first = $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_name'    => 'Walk-in',
            'customer_phone'   => null,
            'customer_tin'     => '456-789-012-000',
            'customer_address' => 'Ampayon, Butuan City',
        ]))->assertCreated();

        $first->assertJsonPath('transaction.customer.tin', '456-789-012-000')
            ->assertJsonPath('transaction.customer.address', 'Ampayon, Butuan City');
        $firstTxId = $first->json('transaction.id');

        // 2. Subsequent Walk-in buyer without TIN/address must NOT inherit the prior walk-in's TIN/address
        $second = $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_name'    => 'Walk-in',
            'customer_phone'   => null,
            'customer_tin'     => null,
            'customer_address' => null,
        ]))->assertCreated();

        $second->assertJsonPath('transaction.customer.tin', null)
            ->assertJsonPath('transaction.customer.address', null);

        // 3. Re-reading the first Walk-in transaction still retains its buyer TIN & address for reprinting
        $this->actingAs($this->cashier)->getJson("/api/transactions/{$firstTxId}")
            ->assertOk()
            ->assertJsonPath('customer.tin', '456-789-012-000')
            ->assertJsonPath('customer.address', 'Ampayon, Butuan City');
    }

    public function test_checkout_validates_customer_tin_and_address_length(): void
    {
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_tin'     => str_repeat('1', 31),
            'customer_address' => str_repeat('A', 501),
        ]))->assertStatus(422)
            ->assertJsonValidationErrors(['customer_tin', 'customer_address']);
    }

    public function test_customer_log_returns_tin_and_address_and_deduplicates_walk_in_rows(): void
    {
        // Named customer with TIN & address
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_name'    => 'Mindanao Heavy Equipment Co.',
            'customer_phone'   => '09175551234',
            'customer_tin'     => '321-654-987-000',
            'customer_address' => 'Libertad, Butuan City',
        ]))->assertCreated();

        // Walk-in #1 with TIN & address
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_name'    => 'Walk-in',
            'customer_phone'   => null,
            'customer_tin'     => '111-222-333-000',
            'customer_address' => 'San Vicente, Butuan City',
        ]))->assertCreated();

        // Walk-in #2 with different TIN & address
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_name'    => 'Walk-in',
            'customer_phone'   => null,
            'customer_tin'     => '444-555-666-000',
            'customer_address' => 'Baan, Butuan City',
        ]))->assertCreated();

        // Walk-in #3 anonymous
        $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_name'    => 'Walk-in',
            'customer_phone'   => null,
            'customer_tin'     => null,
            'customer_address' => null,
        ]))->assertCreated();

        $response = $this->actingAs($this->cashier)->getJson('/api/customer-log')->assertOk();
        $entries = collect($response->json());

        // Named customer exposes saved TIN & address for POS autofill
        $named = $entries->firstWhere('name', 'Mindanao Heavy Equipment Co.');
        $this->assertNotNull($named);
        $this->assertSame('321-654-987-000', $named['tin']);
        $this->assertSame('Libertad, Butuan City', $named['address']);

        // All 3 Walk-in checkouts collapse into ONE Walk-in summary row with null TIN/address
        $walkInRows = $entries->filter(fn (array $row) => Customer::isWalkInName($row['name']))->values();
        $this->assertCount(1, $walkInRows);
        $this->assertSame(3, $walkInRows[0]['tx_count']);
        $this->assertEquals(3000.00, $walkInRows[0]['total_spent']);
        $this->assertNull($walkInRows[0]['tin']);
        $this->assertNull($walkInRows[0]['address']);
    }

    public function test_walk_in_reservation_does_not_attach_to_tin_specific_walk_in_customer(): void
    {
        // Create a Walk-in POS sale that carries TIN & address
        $sale = $this->actingAs($this->cashier)->postJson('/api/pos/checkout', $this->payload([
            'customer_name'    => 'Walk-in',
            'customer_phone'   => null,
            'customer_tin'     => '777-888-999-000',
            'customer_address' => 'Ambago, Butuan City',
        ]))->assertCreated();
        $tinCustomerId = $sale->json('transaction.customer.id');

        // Create a generic Walk-in reservation -> must NOT reuse the TIN-bearing Walk-in customer row
        $res = $this->actingAs($this->cashier)->postJson('/api/reservations', [
            'customer_name'  => 'Walk-in',
            'customer_phone' => '09171110000',
            'payment_method' => 'Cash',
            'payment_type'   => 'deposit50',
            'deposit_amount' => 500.00,
            'items'          => [
                [
                    'product_id' => $this->product->id,
                    'qty'        => 1,
                    'price'      => 1000.00,
                ],
            ],
        ])->assertCreated();

        $resCustomerId = $res->json('reservation.customer.id') ?? $res->json('customer.id');
        $this->assertNotNull($resCustomerId);
        $this->assertNotSame($tinCustomerId, $resCustomerId);

        $resCustomer = Customer::findOrFail($resCustomerId);
        $this->assertNull($resCustomer->tin);
        $this->assertNull($resCustomer->address);
    }
}
