<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\BookingType;
use App\Models\BookingTypeVehicleTypeRate;
use App\Models\BookingVehicle;
use App\Models\Client;
use App\Models\Lead;
use App\Models\Quotation;
use App\Models\QuotationVehicle;
use App\Models\User;
use App\Models\Vehicle;
use App\Models\VehicleType;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class VehicleTypeCrudTest extends TestCase
{
    use RefreshDatabase;

    public function test_vehicle_type_crud_and_rename_cascade(): void
    {
        $user = User::factory()->create(['role' => 'super_admin']);
        Sanctum::actingAs($user);

        // Migration seeds default vehicle types
        $listRes = $this->getJson('/api/vehicle-types');
        $listRes->assertStatus(200);
        $names = collect($listRes->json())->pluck('name')->all();
        $this->assertContains('SUV', $names);
        $this->assertContains('Sedan', $names);
        $this->assertContains('Hatchback', $names);
        $this->assertContains('Bus', $names);

        // Create a custom vehicle type
        $createRes = $this->postJson('/api/vehicle-types', [
            'name' => 'Tempo Traveller',
            'description' => '12-17 Seater Traveller',
            'default_capacity' => 17,
        ]);
        $createRes->assertStatus(201)->assertJsonFragment([
            'name' => 'Tempo Traveller',
            'default_capacity' => 17,
        ]);

        $vtId = $createRes->json('id');

        // Create linked records referencing 'Tempo Traveller'
        $vehicle = Vehicle::create([
            'vehicle_number' => 'RJ-14-TT-9999',
            'model' => 'Force Traveller',
            'brand' => 'Force',
            'type' => 'Tempo Traveller',
            'capacity' => 17,
            'status' => 'active',
            'user_id' => $user->id,
        ]);

        $bt = BookingType::create([
            'name' => 'Outstation',
            'min_km_per_day' => 250,
            'night_charge' => 300,
            'rate_per_km' => 22,
            'base_price' => 5500,
        ]);

        BookingTypeVehicleTypeRate::create([
            'booking_type_id' => $bt->id,
            'vehicle_type' => 'Tempo Traveller',
            'base_price' => 5500,
            'min_km_per_day' => 250,
            'rate_per_km' => 22,
            'night_charge' => 300,
        ]);

        $client = Client::create([
            'name' => 'Test Client',
            'phone' => '9999999999',
            'user_id' => $user->id,
        ]);

        $lead = Lead::create([
            'client_name' => 'Test Lead',
            'phone' => '9999999999',
            'status' => 'New',
            'user_id' => $user->id,
        ]);

        $quotation = Quotation::create([
            'lead_id' => $lead->id,
            'quotation_number' => 'QT-VT-001',
            'date' => '2026-12-22',
            'booking_type_id' => $bt->id,
            'total_amount' => 5500,
            'user_id' => $user->id,
        ]);

        QuotationVehicle::create([
            'quotation_id' => $quotation->id,
            'vehicle_type' => 'Tempo Traveller',
            'quantity' => 1,
            'base_price' => 5500,
            'min_km_per_day' => 250,
            'rate_per_km' => 22,
            'night_charge' => 300,
        ]);

        $booking = Booking::create([
            'client_id' => $client->id,
            'booking_type_id' => $bt->id,
            'from_place' => 'Jaipur',
            'to_place' => 'Udaipur',
            'from_date_time' => '2026-12-23 09:00:00',
            'to_date_time' => '2026-12-24 18:00:00',
            'status' => 'Pending',
            'user_id' => $user->id,
        ]);

        BookingVehicle::create([
            'booking_id' => $booking->id,
            'vehicle_type' => 'Tempo Traveller',
            'quantity' => 1,
            'base_price' => 5500,
            'min_km_per_day' => 250,
            'rate_per_km' => 22,
            'night_charge' => 300,
        ]);

        // Rename 'Tempo Traveller' -> 'Traveller 17 Str' and verify cascade
        $updateRes = $this->putJson("/api/vehicle-types/{$vtId}", [
            'name' => 'Traveller 17 Str',
            'description' => 'Updated 17 Seater',
            'default_capacity' => 17,
        ]);
        $updateRes->assertStatus(200)->assertJsonFragment(['name' => 'Traveller 17 Str']);

        $this->assertDatabaseHas('vehicles', ['id' => $vehicle->id, 'type' => 'Traveller 17 Str']);
        $this->assertDatabaseHas('booking_type_vehicle_type_rates', ['booking_type_id' => $bt->id, 'vehicle_type' => 'Traveller 17 Str']);
        $this->assertDatabaseHas('quotation_vehicles', ['quotation_id' => $quotation->id, 'vehicle_type' => 'Traveller 17 Str']);
        $this->assertDatabaseHas('booking_vehicles', ['booking_id' => $booking->id, 'vehicle_type' => 'Traveller 17 Str']);

        // Delete vehicle type
        $delRes = $this->deleteJson("/api/vehicle-types/{$vtId}");
        $delRes->assertStatus(204);
        $this->assertDatabaseMissing('vehicle_types', ['id' => $vtId]);
    }
}

