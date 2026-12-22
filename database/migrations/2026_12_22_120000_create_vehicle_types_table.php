<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('vehicle_types', function (Blueprint $table) {
            $table->id();
            $table->string('name', 100)->unique();
            $table->string('description', 255)->nullable();
            $table->unsignedInteger('default_capacity')->nullable();
            $table->timestamps();
        });

        $now = now();
        $defaults = [
            ['name' => 'SUV', 'description' => 'Innova, Ertiga etc', 'default_capacity' => 7],
            ['name' => 'Sedan', 'description' => 'Dzire, Etios etc', 'default_capacity' => 4],
            ['name' => 'Hatchback', 'description' => 'WagonR, Swift etc', 'default_capacity' => 4],
            ['name' => 'Bus', 'description' => 'Luxury Coach / Bus / Traveller', 'default_capacity' => 20],
        ];

        foreach ($defaults as $row) {
            DB::table('vehicle_types')->insertOrIgnore([
                'name' => $row['name'],
                'description' => $row['description'],
                'default_capacity' => $row['default_capacity'],
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        // Also backfill any existing distinct types already stored in fleet or rate/vehicle tables
        $existingNames = collect();
        if (Schema::hasTable('vehicles')) {
            $existingNames = $existingNames->merge(DB::table('vehicles')->pluck('type'));
        }
        if (Schema::hasTable('booking_type_vehicle_type_rates')) {
            $existingNames = $existingNames->merge(DB::table('booking_type_vehicle_type_rates')->pluck('vehicle_type'));
        }
        if (Schema::hasTable('quotation_vehicles')) {
            $existingNames = $existingNames->merge(DB::table('quotation_vehicles')->pluck('vehicle_type'));
        }
        if (Schema::hasTable('booking_vehicles')) {
            $existingNames = $existingNames->merge(DB::table('booking_vehicles')->pluck('vehicle_type'));
        }

        foreach ($existingNames->filter()->map(fn ($v) => trim((string) $v))->unique() as $name) {
            if ($name === '') {
                continue;
            }
            DB::table('vehicle_types')->insertOrIgnore([
                'name' => $name,
                'description' => null,
                'default_capacity' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('vehicle_types');
    }
};

