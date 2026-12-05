<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class BookingTypeVehicleRate extends Model
{
    use HasFactory;

    protected $fillable = [
        'booking_type_id',
        'vehicle_id',
        'base_price',
        'min_km_per_day',
        'rate_per_km',
        'night_charge',
    ];

    protected $casts = [
        'booking_type_id' => 'integer',
        'vehicle_id' => 'integer',
        'base_price' => 'float',
        'min_km_per_day' => 'integer',
        'rate_per_km' => 'float',
        'night_charge' => 'float',
    ];

    public function bookingType()
    {
        return $this->belongsTo(BookingType::class);
    }

    public function vehicle()
    {
        return $this->belongsTo(Vehicle::class);
    }
}

