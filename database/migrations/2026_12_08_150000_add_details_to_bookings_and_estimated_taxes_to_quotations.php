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
            $table->decimal('estimated_toll_tax', 10, 2)->default(0)->after('estimated_km');
            $table->decimal('estimated_border_tax', 10, 2)->default(0)->after('estimated_toll_tax');
        });

        Schema::table('bookings', function (Blueprint $table) {
            $table->json('details')->nullable()->after('border_taxes');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn('details');
        });

        Schema::table('quotations', function (Blueprint $table) {
            $table->dropColumn(['estimated_toll_tax', 'estimated_border_tax']);
        });
    }
};

