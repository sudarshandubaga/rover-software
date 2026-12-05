<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\BookingType;
use App\Models\Branch;
use App\Models\Client;
use App\Models\Lead;
use App\Models\Quotation;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class QuotationBookingIntegrationTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;
    protected Branch $branch;
    protected Lead $lead;
    protected Client $client;
    protected BookingType $bookingType;

    protected function setUp(): void
    {
        parent::setUp();

        Http::fake([
            '*' => Http::response('ok', 200),
        ]);

        $this->branch = Branch::create([
            'name' => 'Jaipur Branch',
            'code' => 'JPR-INT',
            'city' => 'Jaipur',
            'status' => 'active',
        ]);

        $this->superAdmin = User::create([
            'name' => 'Admin Int',
            'username' => 'admin_int',
            'email' => 'admin_int@roverrajasthan.com',
            'password' => Hash::make('password'),
            'role' => 'super_admin',
            'branch_id' => $this->branch->id,
            'status' => 'active',
        ]);

        $this->lead = Lead::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $this->branch->id,
            'client_name' => 'Vikramaditya Rathore',
            'phone' => '+91 98290 55443',
            'email' => 'vikram@example.com',
            'status' => 'New',
        ]);

        $this->client = Client::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $this->branch->id,
            'name' => 'Vikramaditya Rathore',
            'phone' => '+91 98290 55443',
            'email' => 'vikram@example.com',
            'status' => 'active',
        ]);

        $this->bookingType = BookingType::create([
            'name' => 'Outstation Innova',
            'min_km_per_day' => 250,
            'night_charge' => 300.00,
            'rate_per_km' => 16.00,
            'base_price' => 4000.00,
        ]);
    }

    public function test_quotation_supports_booking_type_estimated_work_datetimes_and_discounts(): void
    {
        // 2 days: Base = 2 * 4000 = 8000, Row Discount = 500 => Net = 7500, 5% GST = 375 => 7875
        // Extra KM (100 KM): 100 * 16 = 1600, Row Discount = 100 => Net = 1500, 5% GST = 75 => 1575
        // Driver Allowance (2 nights): 2 * 300 = 600, No GST => 600
        // Toll Tax: 400, No GST => 400
        // Row subtotal (after 600 row disc) = 7500 + 1500 + 600 + 400 = 10000
        // GST total = 375 + 75 = 450
        // Total Discount = 250
        // Grand total = 10000 + 450 - 250 = 10200
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/quotations', [
            'lead_id' => $this->lead->id,
            'booking_type_id' => $this->bookingType->id,
            'from_place' => 'Jaipur Airport',
            'to_place' => 'Jodhpur & Jaisalmer',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-12 08:00:00',
            'estimated_work' => '2 days Jodhpur fort tour & desert camp transfer',
            'estimated_km' => 600,
            'driver_allowance' => true,
            'quotation_number' => 'QT-BT-301',
            'date' => '2026-12-05',
            'discount_amount' => 250,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'total_amount' => 0,
            'status' => 'Sent',
            'details' => [
                [
                    'row_key' => 'base_package',
                    'description' => 'Outstation Innova Package (Min 500 KM)',
                    'qty' => 2,
                    'rate' => 4000,
                    'discount' => 500,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'row_key' => 'extra_km',
                    'description' => 'Extra Distance Charges (100 KM)',
                    'qty' => 100,
                    'rate' => 16,
                    'discount' => 100,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'row_key' => 'driver_allowance',
                    'description' => 'Driver Night Allowance',
                    'qty' => 2,
                    'rate' => 300,
                    'discount' => 0,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
                [
                    'description' => 'Toll Tax',
                    'qty' => 1,
                    'rate' => 400,
                    'discount' => 0,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
            ],
        ]);

        $res->assertStatus(201)
            ->assertJsonPath('booking_type_id', $this->bookingType->id)
            ->assertJsonPath('from_place', 'Jaipur Airport')
            ->assertJsonPath('to_place', 'Jodhpur & Jaisalmer')
            ->assertJsonPath('estimated_km', 600)
            ->assertJsonPath('base_price', 4000)
            ->assertJsonPath('rate_per_km', 16)
            ->assertJsonPath('discount_amount', 250)
            ->assertJsonPath('subtotal_amount', 10000)
            ->assertJsonPath('gst_amount', 450);

        $this->assertEquals(10200.0, (float) $res->json('total_amount'));

        $quotation = Quotation::findOrFail($res->json('id'));
        $summary = $quotation->taxSummary();
        $this->assertEquals(600.0, $summary['row_discount_total']);
        $this->assertEquals(250.0, $summary['total_discount']);
        $this->assertEquals(10200.0, $summary['grand_total']);

        // Verify public quotation view displays trip details, estimated work, discounts, and GST
        $publicPage = $this->get('/q/' . $quotation->public_token);
        $publicPage->assertStatus(200)
            ->assertSee('Outstation Innova')
            ->assertSee('Jaipur Airport')
            ->assertSee('Jodhpur &amp; Jaisalmer', false)
            ->assertSee('2 days Jodhpur fort tour &amp; desert camp transfer', false)
            ->assertSee('600 KM')
            ->assertSee('Disc. (₹)')
            ->assertSee('-₹500.00')
            ->assertSee('Total Discount:')
            ->assertSee('10,200.00');
    }

    public function test_booking_allows_rate_override_row_and_total_discount_and_gst_options(): void
    {
        // Booking overrides global BookingType rates (base_price 4000 -> 3800, rate_per_km 16 -> 15, night_charge 300 -> 250)
        // 2 days: Base = 2 * 3800 = 7600, base_discount = 600 => Net Base = 7000
        // 600 KM (min 500): Extra 100 KM * 15 = 1500, extra_km_discount = 200 => Net Extra = 1300
        // Taxable Subtotal = 7000 + 1300 = 8300
        // Non-GST: Driver = 2 * 250 = 500, Toll = 300, Border = 700 => 1500
        // Duty Subtotal = 8300 + 1500 = 9800
        // 12% GST on 8300 ONLY = 996 (CGST 498 + SGST 498)
        // Total Bill Discount = 196
        // Grand Total = 9800 + 996 - 196 = 10600
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/bookings', [
            'client_id' => $this->client->id,
            'booking_type_id' => $this->bookingType->id,
            'base_price' => 3800,
            'min_km_per_day' => 250,
            'rate_per_km' => 15,
            'night_charge' => 250,
            'from_place' => 'Jaipur',
            'to_place' => 'Jaisalmer',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-12 08:00:00',
            'start_km' => 20000,
            'end_km' => 20600,
            'toll_charge' => 300,
            'border_taxes' => [
                ['state_name' => 'Rajasthan Permit', 'amount' => 700],
            ],
            'driver_allowance' => true,
            'base_discount' => 600,
            'extra_km_discount' => 200,
            'discount_amount' => 196,
            'gst_enabled' => true,
            'gst_percent' => 12,
            'status' => 'Completed',
        ]);

        $res->assertStatus(201)
            ->assertJsonPath('base_price', 3800)
            ->assertJsonPath('rate_per_km', 15)
            ->assertJsonPath('night_charge', 250)
            ->assertJsonPath('base_discount', 600)
            ->assertJsonPath('extra_km_discount', 200)
            ->assertJsonPath('discount_amount', 196);

        $booking = Booking::with(['bookingType', 'receipts'])->findOrFail($res->json('id'));
        $bill = $booking->calculateBilling();

        $this->assertEquals(7000.0, $bill['basePackageCost']);
        $this->assertEquals(1300.0, $bill['extraKmCost']);
        $this->assertEquals(8300.0, $bill['taxableSubtotal']);
        $this->assertEquals(1500.0, $bill['nonTaxableCharges']);
        $this->assertEquals(9800.0, $bill['subtotal']);
        $this->assertEquals(996.0, $bill['totalGst']);
        $this->assertEquals(498.0, $bill['cgst']);
        $this->assertEquals(498.0, $bill['sgst']);
        $this->assertEquals(196.0, $bill['totalDiscount']);
        $this->assertEquals(10600.0, $bill['grandTotal']);

        // Update total discount and toggle GST from bill options endpoint
        $patchRes = $this->actingAs($this->superAdmin, 'sanctum')->patchJson("/api/bookings/{$booking->id}/gst", [
            'gst_enabled' => false,
            'discount_amount' => 300,
        ]);
        $patchRes->assertStatus(200)
            ->assertJsonPath('gst_enabled', false)
            ->assertJsonPath('discount_amount', 300);

        $booking->refresh();
        $billAfter = $booking->calculateBilling();
        $this->assertEquals(0.0, $billAfter['totalGst']);
        $this->assertEquals(9500.0, $billAfter['grandTotal']); // 9800 - 300
    }

    public function test_min_price_enforces_booking_type_base_price_in_quotation_and_bill(): void
    {
        // BookingType base_price is 4000.00.
        // Quotation lowers rate to 2500 and applies 500 discount => raw trip charge = 2000 (< 4000).
        // Minimum billable trip price must be enforced at 4000, with 5% GST = 200, plus toll 300 = 4500.
        $qRes = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/quotations', [
            'lead_id' => $this->lead->id,
            'booking_type_id' => $this->bookingType->id,
            'base_price' => 2500,
            'min_km_per_day' => 250,
            'rate_per_km' => 10,
            'night_charge' => 300,
            'estimated_km' => 100,
            'quotation_number' => 'QT-MIN-FLOOR-01',
            'date' => '2026-12-05',
            'discount_amount' => 0,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'total_amount' => 0,
            'status' => 'Draft',
            'details' => [
                [
                    'row_key' => 'base_package',
                    'description' => 'Outstation Innova Package',
                    'qty' => 1,
                    'rate' => 2500,
                    'discount' => 500,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'description' => 'Toll Tax',
                    'qty' => 1,
                    'rate' => 300,
                    'discount' => 0,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
            ],
        ]);

        $qRes->assertStatus(201)
            ->assertJsonPath('subtotal_amount', 4300) // 4000 min base + 300 toll
            ->assertJsonPath('gst_amount', 200); // 5% on 4000 min base
        $this->assertEquals(4500.0, (float) $qRes->json('total_amount'));

        $quotation = Quotation::with('bookingType')->findOrFail($qRes->json('id'));
        $qSummary = $quotation->taxSummary();
        $this->assertTrue($qSummary['min_base_applied']);
        $this->assertEquals(4000.0, $qSummary['min_base_price']);
        $this->assertEquals(2000.0, $qSummary['min_base_adjustment']);

        // Booking with lower rate (2500), lower KM (80 < 250), and discount (500):
        // Raw trip charge = 2000 (< 4000 BookingType.base_price) => enforced to 4000, GST 5% = 200, plus toll 300 = 4500
        $bRes = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/bookings', [
            'client_id' => $this->client->id,
            'booking_type_id' => $this->bookingType->id,
            'base_price' => 2500,
            'min_km_per_day' => 250,
            'rate_per_km' => 10,
            'night_charge' => 300,
            'from_place' => 'Jaipur',
            'to_place' => 'Ajmer',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-10 20:00:00',
            'start_km' => 1000,
            'end_km' => 1080,
            'toll_charge' => 300,
            'driver_allowance' => false,
            'base_discount' => 500,
            'discount_amount' => 0,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'status' => 'Completed',
        ]);

        $bRes->assertStatus(201);
        $booking = Booking::with(['bookingType', 'receipts'])->findOrFail($bRes->json('id'));
        $bill = $booking->calculateBilling();

        $this->assertTrue($bill['minBaseApplied']);
        $this->assertEquals(4000.0, $bill['minBasePrice']);
        $this->assertEquals(2000.0, $bill['minBaseAdjustment']);
        $this->assertEquals(4000.0, $bill['taxableSubtotal']);
        $this->assertEquals(4300.0, $bill['subtotal']);
        $this->assertEquals(200.0, $bill['totalGst']);
        $this->assertEquals(4500.0, $bill['grandTotal']);

        // Even with total discount + GST off, grandTotal cannot drop below base_price (4000)
        $patchRes = $this->actingAs($this->superAdmin, 'sanctum')->patchJson("/api/bookings/{$booking->id}/gst", [
            'gst_enabled' => false,
            'discount_amount' => 1500,
        ]);
        $patchRes->assertStatus(200);
        $booking->refresh();
        $billFloor = $booking->calculateBilling();
        $this->assertEquals(4000.0, $billFloor['grandTotal']);
    }

    public function test_night_charge_is_calculated_from_departure_and_arrival_date_time(): void
    {
        $createBookingForWindow = function (string $from, string $to, bool $allowance = true): Booking {
            $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/bookings', [
                'client_id' => $this->client->id,
                'booking_type_id' => $this->bookingType->id,
                'base_price' => 4000,
                'min_km_per_day' => 250,
                'rate_per_km' => 15,
                'night_charge' => 300,
                'from_place' => 'Jaipur',
                'to_place' => 'Ajmer',
                'from_date_time' => $from,
                'to_date_time' => $to,
                'start_km' => 1000,
                'end_km' => 1150,
                'toll_charge' => 0,
                'driver_allowance' => $allowance,
                'gst_enabled' => true,
                'gst_percent' => 5,
                'status' => 'Completed',
            ]);
            $res->assertStatus(201);

            return Booking::with(['bookingType', 'receipts'])->findOrFail($res->json('id'));
        };

        // 1. Same-day daytime trip (08:00 -> 20:00): 0 nights => driverAllow = 0 even with toggle on
        $daytime = $createBookingForWindow('2026-12-10 08:00:00', '2026-12-10 20:00:00', true);
        $daytimeBill = $daytime->calculateBilling();
        $this->assertSame(1, $daytimeBill['days']);
        $this->assertSame(0, $daytimeBill['nights']);
        $this->assertEquals(0.0, $daytimeBill['driverAllow']);
        $this->assertEquals(4200.0, $daytimeBill['grandTotal']); // 4000 + 5% GST (200)

        // 2. Boundary ending cleanly at 22:00: 0 nights
        $untilCutoff = $createBookingForWindow('2026-12-10 08:00:00', '2026-12-10 22:00:00', true);
        $this->assertSame(0, $untilCutoff->calculateTripNights());
        $this->assertEquals(0.0, $untilCutoff->calculateBilling()['driverAllow']);

        // 3. Two calendar days crossing only 1 night (Dec 10 09:00 -> Dec 11 18:00 = 33h => 2 days, 1 night)
        $overnightTwoDay = $createBookingForWindow('2026-12-10 09:00:00', '2026-12-11 18:00:00', true);
        $overnightBill = $overnightTwoDay->calculateBilling();
        $this->assertSame(2, $overnightBill['days']);
        $this->assertSame(1, $overnightBill['nights']);
        $this->assertEquals(300.0, $overnightBill['driverAllow']); // 1 night * 300 (not 2 days * 300)
        // Base 2*4000=8000 + 5% GST (400) + 300 night (no GST) = 8700
        $this->assertEquals(8700.0, $overnightBill['grandTotal']);

        // 4. Late-night return same evening (Dec 10 18:00 -> Dec 10 23:30): 1 day, 1 night
        $lateNight = $createBookingForWindow('2026-12-10 18:00:00', '2026-12-10 23:30:00', true);
        $lateNightBill = $lateNight->calculateBilling();
        $this->assertSame(1, $lateNightBill['days']);
        $this->assertSame(1, $lateNightBill['nights']);
        $this->assertEquals(300.0, $lateNightBill['driverAllow']);

        // 5. Early-morning trip inside night hours (Dec 11 01:00 -> Dec 11 05:00): 1 day, 1 night
        $earlyMorning = $createBookingForWindow('2026-12-11 01:00:00', '2026-12-11 05:00:00', true);
        $earlyMorningBill = $earlyMorning->calculateBilling();
        $this->assertSame(1, $earlyMorningBill['days']);
        $this->assertSame(1, $earlyMorningBill['nights']);
        $this->assertEquals(300.0, $earlyMorningBill['driverAllow']);

        // 6. Toggle off still suppresses night charge even for overnight trips
        $noAllowance = $createBookingForWindow('2026-12-10 09:00:00', '2026-12-12 08:00:00', false);
        $noAllowanceBill = $noAllowance->calculateBilling();
        $this->assertSame(2, $noAllowanceBill['nights']);
        $this->assertEquals(0.0, $noAllowanceBill['driverAllow']);

        // 7. User can manually override total night allowance on booking, and reset back to auto
        $overnightTwoDay->load('client');
        $overrideRes = $this->actingAs($this->superAdmin, 'sanctum')->putJson("/api/bookings/{$overnightTwoDay->id}", [
            'client_id' => $this->client->id,
            'booking_type_id' => $this->bookingType->id,
            'from_place' => 'Jaipur',
            'to_place' => 'Ajmer',
            'from_date_time' => '2026-12-10 09:00:00',
            'to_date_time' => '2026-12-11 18:00:00',
            'driver_allowance' => true,
            'night_allowance_amount' => 550,
            'status' => 'Completed',
        ]);
        $overrideRes->assertStatus(200);
        $overnightTwoDay->refresh();
        $overrideBill = $overnightTwoDay->calculateBilling();
        $this->assertTrue($overrideBill['isManualDriverAllow']);
        $this->assertEquals(300.0, $overrideBill['autoDriverAllow']);
        $this->assertEquals(550.0, $overrideBill['driverAllow']);
        // 8000 + 400 GST + 550 manual night allowance = 8950
        $this->assertEquals(8950.0, $overrideBill['grandTotal']);

        // Clearing manual night_allowance_amount restores auto calculation (300)
        $resetRes = $this->actingAs($this->superAdmin, 'sanctum')->putJson("/api/bookings/{$overnightTwoDay->id}", [
            'client_id' => $this->client->id,
            'booking_type_id' => $this->bookingType->id,
            'from_place' => 'Jaipur',
            'to_place' => 'Ajmer',
            'from_date_time' => '2026-12-10 09:00:00',
            'to_date_time' => '2026-12-11 18:00:00',
            'driver_allowance' => true,
            'night_allowance_amount' => null,
            'status' => 'Completed',
        ]);
        $resetRes->assertStatus(200);
        $overnightTwoDay->refresh();
        $resetBill = $overnightTwoDay->calculateBilling();
        $this->assertFalse($resetBill['isManualDriverAllow']);
        $this->assertEquals(300.0, $resetBill['driverAllow']);
        $this->assertEquals(8700.0, $resetBill['grandTotal']);
    }

    public function test_quotation_supports_estimated_toll_tax_and_border_tax(): void
    {
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/quotations', [
            'lead_id' => $this->lead->id,
            'booking_type_id' => $this->bookingType->id,
            'from_place' => 'Jaipur',
            'to_place' => 'Delhi',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-10 20:00:00',
            'estimated_km' => 250,
            'estimated_toll_tax' => 650,
            'estimated_border_tax' => 1200,
            'base_price' => 4000,
            'min_km_per_day' => 250,
            'rate_per_km' => 15,
            'night_charge' => 300,
            'driver_allowance' => false,
            'quotation_number' => 'QT-TOLL-BORDER-01',
            'date' => '2026-12-05',
            'discount_amount' => 0,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'total_amount' => 0,
            'status' => 'Sent',
            'details' => [
                [
                    'row_key' => 'base_package',
                    'description' => 'Outstation Innova Package',
                    'qty' => 1,
                    'rate' => 4000,
                    'discount' => 0,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'row_key' => 'toll_tax',
                    'description' => 'Estimated Toll Tax',
                    'qty' => 1,
                    'rate' => 650,
                    'discount' => 0,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
                [
                    'row_key' => 'border_tax',
                    'description' => 'Estimated Border Entry Tax',
                    'qty' => 1,
                    'rate' => 1200,
                    'discount' => 0,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
            ],
        ]);

        $res->assertStatus(201)
            ->assertJsonPath('estimated_toll_tax', 650)
            ->assertJsonPath('estimated_border_tax', 1200)
            ->assertJsonPath('subtotal_amount', 5850) // 4000 + 650 + 1200
            ->assertJsonPath('gst_amount', 200); // 5% only on 4000

        $this->assertEquals(6050.0, (float) $res->json('total_amount'));

        $publicRes = $this->get('/q/' . $res->json('public_token'));
        $publicRes->assertStatus(200)
            ->assertSee('Estimated Toll Tax')
            ->assertSee('Estimated Border Entry Tax');
    }

    public function test_booking_supports_multiple_line_item_rows_with_rate_discount_and_gst(): void
    {
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/bookings', [
            'client_id' => $this->client->id,
            'booking_type_id' => $this->bookingType->id,
            'base_price' => 4500,
            'min_km_per_day' => 250,
            'rate_per_km' => 16,
            'night_charge' => 300,
            'from_place' => 'Jaipur',
            'to_place' => 'Jodhpur',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-11 20:00:00',
            'start_km' => 1000,
            'end_km' => 1550,
            'toll_charge' => 600,
            'driver_allowance' => false,
            'base_discount' => 500,
            'extra_km_discount' => 100,
            'discount_amount' => 90,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'status' => 'Completed',
            'details' => [
                [
                    'row_key' => 'base_package',
                    'description' => 'Outstation Innova Package (Min 500 KM)',
                    'qty' => 2,
                    'rate' => 4500,
                    'discount' => 500,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'row_key' => 'extra_km',
                    'description' => 'Extra Distance Charges (50 KM)',
                    'qty' => 50,
                    'rate' => 16,
                    'discount' => 100,
                    'has_gst' => true,
                    'gst_percent' => 12,
                ],
                [
                    'description' => 'Toll Tax (2 Plazas)',
                    'qty' => 2,
                    'rate' => 300,
                    'discount' => 0,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
                [
                    'description' => 'Night Sightseeing Permit',
                    'qty' => 1,
                    'rate' => 1200,
                    'discount' => 200,
                    'has_gst' => true,
                    'gst_percent' => 18,
                ],
            ],
        ]);

        $res->assertStatus(201);
        $booking = Booking::with(['bookingType', 'receipts'])->findOrFail($res->json('id'));
        $bill = $booking->calculateBilling();

        $this->assertTrue($bill['hasLineItems']);
        $this->assertCount(4, $bill['items']);
        // Row net totals: 8500 + 700 + 600 + 1000 = 10800; row discounts: 500 + 100 + 200 = 800
        $this->assertEquals(800.0, $bill['rowDiscountTotal']);
        $this->assertEquals(10800.0, $bill['subtotal']);
        // GST: 8500*5%=425 + 700*12%=84 + 1000*18%=180 = 689
        $this->assertEquals(689.0, $bill['totalGst']);
        $this->assertCount(3, $bill['breakdown']);
        // Grand total: 10800 + 689 - 90 = 11399
        $this->assertEquals(11399.0, $bill['grandTotal']);

        // Toggling GST off via bill options updates non-exempt rows in details
        $patchRes = $this->actingAs($this->superAdmin, 'sanctum')->patchJson("/api/bookings/{$booking->id}/gst", [
            'gst_enabled' => false,
            'discount_amount' => 0,
        ]);
        $patchRes->assertStatus(200);
        $booking->refresh();
        $billNoGst = $booking->calculateBilling();
        $this->assertEquals(0.0, $billNoGst['totalGst']);
        $this->assertEquals(10800.0, $billNoGst['grandTotal']);
    }
}

