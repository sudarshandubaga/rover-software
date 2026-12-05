<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\BookingType;
use App\Models\Branch;
use App\Models\Client;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class BookingBillingGstTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;
    protected Branch $branch;
    protected Client $client;
    protected BookingType $bookingType;

    protected function setUp(): void
    {
        parent::setUp();

        Http::fake([
            '*' => Http::response('ok', 200),
        ]);

        $this->branch = Branch::create([
            'name' => 'Jaipur Main',
            'code' => 'JPR-BILL',
            'city' => 'Jaipur',
            'status' => 'active',
        ]);

        $this->superAdmin = User::create([
            'name' => 'Billing Admin',
            'username' => 'bill_admin',
            'email' => 'bill_admin@roverrajasthan.com',
            'password' => Hash::make('password'),
            'role' => 'super_admin',
            'branch_id' => $this->branch->id,
            'status' => 'active',
        ]);

        $this->client = Client::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $this->branch->id,
            'name' => 'Rajeshwar Singh',
            'phone' => '+91 98290 22334',
            'status' => 'active',
        ]);

        $this->bookingType = BookingType::create([
            'name' => 'Outstation SUV',
            'min_km_per_day' => 250,
            'night_charge' => 300.00,
            'rate_per_km' => 15.00,
            'base_price' => 3500.00,
        ]);
    }

    public function test_bill_gst_excludes_toll_driver_allowance_parking_and_border_entry(): void
    {
        // 2 days: base = 2 * 3500 = 7000
        // Package KM = 2 * 250 = 500 KM; traveled = 600 KM => 100 extra KM * 15 = 1500
        // Taxable charges = 7000 + 1500 = 8500
        // Non-GST charges: driver allowance = 2 * 300 = 600, toll = 450, parking = 200, border = 1000 => 2250
        // Subtotal = 8500 + 2250 = 10750
        // With 5% GST on 8500 ONLY => GST = 425 (CGST 212.50 + SGST 212.50), Grand total = 11175
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/bookings', [
            'client_id' => $this->client->id,
            'booking_type_id' => $this->bookingType->id,
            'from_place' => 'Jaipur',
            'to_place' => 'Udaipur',
            'from_date_time' => '2026-12-01 08:00:00',
            'to_date_time' => '2026-12-03 08:00:00',
            'start_km' => 10000,
            'end_km' => 10600,
            'toll_charge' => 450,
            'parking_charges' => [
                ['location' => 'City Palace', 'amount' => 200],
            ],
            'border_taxes' => [
                ['state_name' => 'Gujarat', 'amount' => 1000],
            ],
            'driver_allowance' => true,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'status' => 'Completed',
        ]);

        $res->assertStatus(201)
            ->assertJsonPath('gst_enabled', true)
            ->assertJsonPath('gst_percent', 5);

        $booking = Booking::with(['bookingType', 'receipts'])->findOrFail($res->json('id'));
        $bill = $booking->calculateBilling();

        $this->assertEquals(8500.0, $bill['taxableSubtotal']);
        $this->assertEquals(2250.0, $bill['nonTaxableCharges']);
        $this->assertEquals(10750.0, $bill['subtotal']);
        $this->assertEquals(425.0, $bill['totalGst']);
        $this->assertEquals(212.5, $bill['cgst']);
        $this->assertEquals(212.5, $bill['sgst']);
        $this->assertEquals(11175.0, $bill['grandTotal']);

        // Toggle GST off via bill GST endpoint
        $offRes = $this->actingAs($this->superAdmin, 'sanctum')->patchJson("/api/bookings/{$booking->id}/gst", [
            'gst_enabled' => false,
        ]);
        $offRes->assertStatus(200)
            ->assertJsonPath('gst_enabled', false);

        $booking->refresh();
        $billWithoutGst = $booking->calculateBilling();
        $this->assertFalse($billWithoutGst['gstEnabled']);
        $this->assertEquals(0.0, $billWithoutGst['totalGst']);
        $this->assertEquals(10750.0, $billWithoutGst['grandTotal']);

        // Switch GST on at 12% via bill GST endpoint -> still applies only to 8500, NOT toll/driver/border/parking
        $on12Res = $this->actingAs($this->superAdmin, 'sanctum')->patchJson("/api/bookings/{$booking->id}/gst", [
            'gst_enabled' => true,
            'gst_percent' => 12,
        ]);
        $on12Res->assertStatus(200)
            ->assertJsonPath('gst_enabled', true)
            ->assertJsonPath('gst_percent', 12);

        $booking->refresh();
        $billAt12 = $booking->calculateBilling();
        $this->assertEquals(1020.0, $billAt12['totalGst']); // 12% of 8500
        $this->assertEquals(510.0, $billAt12['cgst']);
        $this->assertEquals(510.0, $billAt12['sgst']);
        $this->assertEquals(11770.0, $billAt12['grandTotal']); // 10750 + 1020
    }
}

