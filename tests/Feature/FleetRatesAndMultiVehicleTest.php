<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Branch;
use App\Models\Client;
use App\Models\Lead;
use App\Models\Quotation;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class FleetRatesAndMultiVehicleTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;
    protected Lead $lead;
    protected Client $client;
    protected Vehicle $creta;
    protected Vehicle $miniBus;

    protected function setUp(): void
    {
        parent::setUp();

        $branch = Branch::create([
            'name' => 'Jaipur Main',
            'code' => 'JPR-01',
            'status' => 'active',
        ]);

        $this->superAdmin = User::create([
            'name' => 'Super Admin',
            'username' => 'admin_fleet',
            'email' => 'admin_fleet@roverrajasthan.com',
            'password' => Hash::make('password'),
            'role' => 'super_admin',
            'branch_id' => $branch->id,
            'status' => 'active',
        ]);

        $this->lead = Lead::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $branch->id,
            'client_name' => 'Sharma Group',
            'phone' => '9829098290',
            'status' => 'New',
        ]);

        $this->client = Client::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $branch->id,
            'name' => 'Sharma Group',
            'phone' => '9829098290',
        ]);

        $this->creta = Vehicle::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $branch->id,
            'vehicle_number' => 'RJ14-CR-0001',
            'brand' => 'Hyundai',
            'model' => 'Creta',
            'type' => 'SUV',
            'capacity' => 5,
            'status' => 'active',
        ]);

        $this->miniBus = Vehicle::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $branch->id,
            'vehicle_number' => 'RJ14-MB-0002',
            'brand' => 'Force',
            'model' => 'Mini Bus',
            'type' => 'Bus',
            'capacity' => 26,
            'status' => 'active',
        ]);
    }

    public function test_booking_type_supports_vehicle_wise_fleet_rates(): void
    {
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/booking-types', [
            'name' => 'Outstation Fleet',
            'base_price' => 2500,
            'min_km_per_day' => 250,
            'rate_per_km' => 12,
            'night_charge' => 250,
            'vehicle_rates' => [
                [
                    'vehicle_id' => $this->creta->id,
                    'base_price' => 3000,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 14,
                    'night_charge' => 300,
                ],
                [
                    'vehicle_id' => $this->miniBus->id,
                    'base_price' => 6500,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 28,
                    'night_charge' => 500,
                ],
            ],
        ]);

        $res->assertStatus(201)->assertJsonCount(2, 'vehicle_rates');

        $listRes = $this->actingAs($this->superAdmin, 'sanctum')->getJson('/api/booking-types');
        $listRes->assertStatus(200);
        $bt = collect($listRes->json())->firstWhere('id', $res->json('id'));
        $this->assertNotNull($bt);
        $this->assertCount(2, $bt['vehicle_rates']);
        $cretaRate = collect($bt['vehicle_rates'])->firstWhere('vehicle_id', $this->creta->id);
        $this->assertEquals(3000.0, (float) $cretaRate['base_price']);
        $this->assertEquals(14.0, (float) $cretaRate['rate_per_km']);

        // Updating rates replaces previous list cleanly
        $updateRes = $this->actingAs($this->superAdmin, 'sanctum')->putJson("/api/booking-types/{$res->json('id')}", [
            'name' => 'Outstation Fleet',
            'base_price' => 2500,
            'min_km_per_day' => 250,
            'rate_per_km' => 12,
            'night_charge' => 250,
            'vehicle_rates' => [
                [
                    'vehicle_id' => $this->creta->id,
                    'base_price' => 3200,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 15,
                    'night_charge' => 350,
                ],
            ],
        ]);
        $updateRes->assertStatus(200)->assertJsonCount(1, 'vehicle_rates');
    }

    public function test_booking_type_supports_vehicle_type_rates_and_multi_vehicle_type_quotes(): void
    {
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/booking-types', [
            'name' => 'Outstation Type Wise',
            'base_price' => 2500,
            'min_km_per_day' => 250,
            'rate_per_km' => 12,
            'night_charge' => 250,
            'vehicle_type_rates' => [
                [
                    'vehicle_type' => 'SUV',
                    'base_price' => 3200,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 15,
                    'night_charge' => 300,
                ],
                [
                    'vehicle_type' => 'Bus',
                    'base_price' => 7000,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 30,
                    'night_charge' => 500,
                ],
            ],
        ]);

        $res->assertStatus(201)->assertJsonCount(2, 'vehicle_type_rates');

        $btId = $res->json('id');
        $qRes = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/quotations', [
            'lead_id' => $this->lead->id,
            'booking_type_id' => $btId,
            'from_place' => 'Jaipur',
            'to_place' => 'Jaisalmer',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-11 20:00:00',
            'quotation_number' => 'QT-VTYPE-01',
            'date' => '2026-12-05',
            'total_amount' => 0,
            'discount_amount' => 0,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'status' => 'Sent',
            'vehicles' => [
                [
                    'vehicle_type' => 'SUV',
                    'vehicle_label' => 'Creta',
                    'quantity' => 2,
                    'use_same_schedule' => true,
                    'base_price' => 3200,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 15,
                    'night_charge' => 300,
                    'driver_allowance' => true,
                ],
                [
                    'vehicle_type' => 'Bus',
                    'vehicle_label' => 'Mini Bus',
                    'quantity' => 1,
                    'use_same_schedule' => true,
                    'base_price' => 7000,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 30,
                    'night_charge' => 500,
                    'driver_allowance' => true,
                ],
            ],
            'details' => [
                [
                    'row_key' => 'veh_base_0',
                    'description' => '2× Creta (SUV) - Outstation Type Wise (2D, Min 500 KM)',
                    'qty' => 4,
                    'rate' => 3200,
                    'discount' => 0,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'row_key' => 'veh_base_1',
                    'description' => 'Mini Bus (Bus) - Outstation Type Wise (2D, Min 500 KM)',
                    'qty' => 2,
                    'rate' => 7000,
                    'discount' => 0,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
            ],
        ]);

        $qRes->assertStatus(201)->assertJsonCount(2, 'vehicles');
        $this->assertSame('SUV', $qRes->json('vehicles.0.vehicle_type'));
        $this->assertSame('Bus', $qRes->json('vehicles.1.vehicle_type'));
        $this->assertEquals(26800.0, (float) $qRes->json('subtotal_amount')); // 12800 + 14000
        $this->assertEquals(28140.0, (float) $qRes->json('total_amount')); // + 1340 GST
    }

    public function test_quotation_and_booking_support_multiple_vehicles_with_same_or_custom_schedules(): void
    {
        $btRes = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/booking-types', [
            'name' => 'Wedding Tour',
            'base_price' => 2500,
            'min_km_per_day' => 250,
            'rate_per_km' => 12,
            'night_charge' => 250,
            'vehicle_rates' => [
                [
                    'vehicle_id' => $this->creta->id,
                    'base_price' => 3000,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 14,
                    'night_charge' => 300,
                ],
                [
                    'vehicle_id' => $this->miniBus->id,
                    'base_price' => 6500,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 28,
                    'night_charge' => 500,
                ],
            ],
        ]);
        $btId = $btRes->json('id');

        // Quotation for 2x Hyundai Creta (2 days same schedule) + 1x Force Mini Bus (1 day custom schedule)
        $qRes = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/quotations', [
            'lead_id' => $this->lead->id,
            'booking_type_id' => $btId,
            'from_place' => 'Jaipur',
            'to_place' => 'Udaipur',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-11 20:00:00',
            'quotation_number' => 'QT-FLEET-01',
            'date' => '2026-12-05',
            'total_amount' => 0,
            'discount_amount' => 0,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'status' => 'Sent',
            'vehicles' => [
                [
                    'vehicle_id' => $this->creta->id,
                    'vehicle_label' => 'Hyundai Creta',
                    'quantity' => 2,
                    'use_same_schedule' => true,
                    'base_price' => 3000,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 14,
                    'night_charge' => 300,
                    'driver_allowance' => true,
                ],
                [
                    'vehicle_id' => $this->miniBus->id,
                    'vehicle_label' => 'Force Mini Bus',
                    'quantity' => 1,
                    'use_same_schedule' => false,
                    'from_date_time' => '2026-12-10 08:00:00',
                    'to_date_time' => '2026-12-10 20:00:00',
                    'base_price' => 6500,
                    'min_km_per_day' => 250,
                    'rate_per_km' => 28,
                    'night_charge' => 500,
                    'driver_allowance' => false,
                ],
            ],
            'details' => [
                [
                    'row_key' => 'veh_base_0',
                    'description' => '2× Hyundai Creta - Wedding Tour (2D, Min 500 KM)',
                    'qty' => 4, // 2 Creta * 2 days
                    'rate' => 3000,
                    'discount' => 0,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'row_key' => 'veh_driver_0',
                    'description' => '2× Hyundai Creta Driver Night Allowance',
                    'qty' => 2, // 2 Creta * 1 night
                    'rate' => 300,
                    'discount' => 0,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
                [
                    'row_key' => 'veh_base_1',
                    'description' => 'Force Mini Bus - Wedding Tour (1D, Min 250 KM)',
                    'qty' => 1,
                    'rate' => 6500,
                    'discount' => 0,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
            ],
        ]);

        $qRes->assertStatus(201)->assertJsonCount(2, 'vehicles');
        // Taxable = 12000 + 6500 = 18500; GST 5% = 925; Non-taxable night = 600; Total = 20025
        $this->assertEquals(19100.0, (float) $qRes->json('subtotal_amount'));
        $this->assertEquals(925.0, (float) $qRes->json('gst_amount'));
        $this->assertEquals(20025.0, (float) $qRes->json('total_amount'));

        $publicRes = $this->get('/q/' . $qRes->json('public_token'));
        $publicRes->assertStatus(200)->assertSee('2× Hyundai Creta')->assertSee('Force Mini Bus');

        // Multi-vehicle Booking
        $bRes = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/bookings', [
            'client_id' => $this->client->id,
            'booking_type_id' => $btId,
            'from_place' => 'Jaipur',
            'to_place' => 'Udaipur',
            'from_date_time' => '2026-12-10 08:00:00',
            'to_date_time' => '2026-12-11 20:00:00',
            'driver_allowance' => true,
            'gst_enabled' => true,
            'gst_percent' => 5,
            'status' => 'Completed',
            'vehicles' => $qRes->json('vehicles'),
            'details' => Quotation::find($qRes->json('id'))->details,
        ]);

        $bRes->assertStatus(201)->assertJsonCount(2, 'vehicles');
        $booking = Booking::with(['bookingType', 'vehicles', 'receipts'])->findOrFail($bRes->json('id'));
        $bill = $booking->calculateBilling();
        $this->assertTrue($bill['hasLineItems']);
        $this->assertEquals(19100.0, $bill['subtotal']);
        $this->assertEquals(925.0, $bill['totalGst']);
        $this->assertEquals(20025.0, $bill['grandTotal']);
    }
}

