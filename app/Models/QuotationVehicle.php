<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class QuotationVehicle extends Model
{
    use HasFactory;

    protected $fillable = [
        'quotation_id',
        'vehicle_id',
        'vehicle_type',
        'vehicle_label',
        'quantity',
        'use_same_schedule',
        'from_date_time',
        'to_date_time',
        'base_price',
        'min_km_per_day',
        'rate_per_km',
        'night_charge',
        'estimated_km',
        'driver_allowance',
        'night_allowance_amount',
    ];

    protected $casts = [
        'quotation_id' => 'integer',
        'vehicle_id' => 'integer',
        'quantity' => 'integer',
        'use_same_schedule' => 'boolean',
        'from_date_time' => 'datetime',
        'to_date_time' => 'datetime',
        'base_price' => 'float',
        'min_km_per_day' => 'integer',
        'rate_per_km' => 'float',
        'night_charge' => 'float',
        'estimated_km' => 'integer',
        'driver_allowance' => 'boolean',
        'night_allowance_amount' => 'float',
    ];

    public function quotation()
    {
        return $this->belongsTo(Quotation::class);
    }

    public function vehicle()
    {
        return $this->belongsTo(Vehicle::class);
    }
}

