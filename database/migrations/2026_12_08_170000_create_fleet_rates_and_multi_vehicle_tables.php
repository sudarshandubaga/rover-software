<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('booking_type_vehicle_rates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('booking_type_id')->constrained('booking_types')->cascadeOnDelete();
            $table->foreignId('vehicle_id')->constrained('vehicles')->cascadeOnDelete();
            $table->decimal('base_price', 10, 2)->default(0);
            $table->integer('min_km_per_day')->default(0);
            $table->decimal('rate_per_km', 10, 2)->default(0);
            $table->decimal('night_charge', 10, 2)->default(0);
            $table->timestamps();

            $table->unique(['booking_type_id', 'vehicle_id'], 'bt_vehicle_rates_unique');
        });

        Schema::create('quotation_vehicles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('quotation_id')->constrained('quotations')->cascadeOnDelete();
            $table->foreignId('vehicle_id')->nullable()->constrained('vehicles')->nullOnDelete();
            $table->string('vehicle_label')->nullable();
            $table->integer('quantity')->default(1);
            $table->boolean('use_same_schedule')->default(true);
            $table->dateTime('from_date_time')->nullable();
            $table->dateTime('to_date_time')->nullable();
            $table->decimal('base_price', 10, 2)->default(0);
            $table->integer('min_km_per_day')->default(0);
            $table->decimal('rate_per_km', 10, 2)->default(0);
            $table->decimal('night_charge', 10, 2)->default(0);
            $table->integer('estimated_km')->nullable();
            $table->boolean('driver_allowance')->default(false);
            $table->decimal('night_allowance_amount', 10, 2)->nullable();
            $table->timestamps();
        });

        Schema::create('booking_vehicles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('booking_id')->constrained('bookings')->cascadeOnDelete();
            $table->foreignId('vehicle_id')->nullable()->constrained('vehicles')->nullOnDelete();
            $table->foreignId('driver_id')->nullable()->constrained('drivers')->nullOnDelete();
            $table->string('vehicle_label')->nullable();
            $table->integer('quantity')->default(1);
            $table->boolean('use_same_schedule')->default(true);
            $table->dateTime('from_date_time')->nullable();
            $table->dateTime('to_date_time')->nullable();
            $table->decimal('base_price', 10, 2)->default(0);
            $table->integer('min_km_per_day')->default(0);
            $table->decimal('rate_per_km', 10, 2)->default(0);
            $table->decimal('night_charge', 10, 2)->default(0);
            $table->integer('start_km')->nullable();
            $table->integer('end_km')->nullable();
            $table->boolean('driver_allowance')->default(false);
            $table->decimal('night_allowance_amount', 10, 2)->nullable();
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('booking_vehicles');
        Schema::dropIfExists('quotation_vehicles');
        Schema::dropIfExists('booking_type_vehicle_rates');
    }
};
