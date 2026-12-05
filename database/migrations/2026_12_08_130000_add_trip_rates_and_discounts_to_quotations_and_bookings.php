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
        Schema::table('quotations', function (Blueprint $table) {
            $table->foreignId('booking_type_id')->nullable()->after('lead_id')->constrained('booking_types')->nullOnDelete();
            $table->string('from_place')->nullable()->after('booking_type_id');
            $table->string('to_place')->nullable()->after('from_place');
            $table->dateTime('from_date_time')->nullable()->after('to_place');
            $table->dateTime('to_date_time')->nullable()->after('from_date_time');
            $table->text('estimated_work')->nullable()->after('to_date_time');
            $table->integer('estimated_km')->nullable()->after('estimated_work');
            $table->decimal('base_price', 10, 2)->nullable()->after('estimated_km');
            $table->integer('min_km_per_day')->nullable()->after('base_price');
            $table->decimal('rate_per_km', 10, 2)->nullable()->after('min_km_per_day');
            $table->decimal('night_charge', 10, 2)->nullable()->after('rate_per_km');
            $table->boolean('driver_allowance')->default(false)->after('night_charge');
            $table->decimal('discount_amount', 10, 2)->default(0)->after('total_amount');
            $table->boolean('gst_enabled')->default(true)->after('discount_amount');
            $table->decimal('gst_percent', 5, 2)->default(5.00)->after('gst_enabled');
        });

        Schema::table('bookings', function (Blueprint $table) {
            $table->decimal('base_price', 10, 2)->nullable()->after('booking_type_id');
            $table->integer('min_km_per_day')->nullable()->after('base_price');
            $table->decimal('rate_per_km', 10, 2)->nullable()->after('min_km_per_day');
            $table->decimal('night_charge', 10, 2)->nullable()->after('rate_per_km');
            $table->decimal('base_discount', 10, 2)->default(0)->after('driver_allowance');
            $table->decimal('extra_km_discount', 10, 2)->default(0)->after('base_discount');
            $table->decimal('discount_amount', 10, 2)->default(0)->after('extra_km_discount');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn([
                'base_price',
                'min_km_per_day',
                'rate_per_km',
                'night_charge',
                'base_discount',
                'extra_km_discount',
                'discount_amount',
            ]);
        });

        Schema::table('quotations', function (Blueprint $table) {
            $table->dropForeign(['booking_type_id']);
            $table->dropColumn([
                'booking_type_id',
                'from_place',
                'to_place',
                'from_date_time',
                'to_date_time',
                'estimated_work',
                'estimated_km',
                'base_price',
                'min_km_per_day',
                'rate_per_km',
                'night_charge',
                'driver_allowance',
                'discount_amount',
                'gst_enabled',
                'gst_percent',
            ]);
        });
    }
};

