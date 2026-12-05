<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class BookingVehicle extends Model
{
    use HasFactory;

    protected $fillable = [
        'booking_id',
        'vehicle_id',
        'vehicle_type',
        'driver_id',
        'vehicle_label',
        'quantity',
        'use_same_schedule',
        'from_date_time',
        'to_date_time',
        'base_price',
        'min_km_per_day',
        'rate_per_km',
        'night_charge',
        'start_km',
        'end_km',
        'driver_allowance',
        'night_allowance_amount',
    ];

    protected $casts = [
        'booking_id' => 'integer',
        'vehicle_id' => 'integer',
        'driver_id' => 'integer',
        'quantity' => 'integer',
        'use_same_schedule' => 'boolean',
        'from_date_time' => 'datetime',
        'to_date_time' => 'datetime',
        'base_price' => 'float',
        'min_km_per_day' => 'integer',
        'rate_per_km' => 'float',
        'night_charge' => 'float',
        'start_km' => 'integer',
        'end_km' => 'integer',
        'driver_allowance' => 'boolean',
        'night_allowance_amount' => 'float',
    ];

    public function booking()
    {
        return $this->belongsTo(Booking::class);
    }

    public function vehicle()
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function driver()
    {
        return $this->belongsTo(Driver::class);
    }
}

