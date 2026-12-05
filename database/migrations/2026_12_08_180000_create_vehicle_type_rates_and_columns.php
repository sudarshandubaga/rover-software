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
        Schema::create('booking_type_vehicle_type_rates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('booking_type_id')->constrained('booking_types')->cascadeOnDelete();
            $table->string('vehicle_type');
            $table->decimal('base_price', 10, 2)->default(0);
            $table->integer('min_km_per_day')->default(0);
            $table->decimal('rate_per_km', 10, 2)->default(0);
            $table->decimal('night_charge', 10, 2)->default(0);
            $table->timestamps();

            $table->unique(['booking_type_id', 'vehicle_type'], 'bt_vtype_rates_unique');
        });

        Schema::table('quotation_vehicles', function (Blueprint $table) {
            $table->string('vehicle_type')->nullable()->after('vehicle_id');
        });

        Schema::table('booking_vehicles', function (Blueprint $table) {
            $table->string('vehicle_type')->nullable()->after('vehicle_id');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('booking_vehicles', function (Blueprint $table) {
            $table->dropColumn('vehicle_type');
        });

        Schema::table('quotation_vehicles', function (Blueprint $table) {
            $table->dropColumn('vehicle_type');
        });

        Schema::dropIfExists('booking_type_vehicle_type_rates');
    }
};

