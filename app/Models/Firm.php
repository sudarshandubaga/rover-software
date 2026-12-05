<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Firm extends Model
{
    use HasFactory;

    protected $fillable = [
        'name',
        'logo',
        'address',
        'phone',
        'email',
        'gst_number',
        'pan_number',
        'bank_name',
        'bank_account_no',
        'bank_ifsc',
    ];

    /**
     * Shared validation rules for creating or updating a firm.
     *
     * @return array<string, string>
     */
    public static function validationRules(): array
    {
        return [
            'name' => 'required|string|max:255',
            'logo' => 'nullable|string',
            'address' => 'nullable|string',
            'phone' => 'nullable|string|max:100',
            'email' => 'nullable|email|max:255',
            'gst_number' => 'nullable|string|max:30',
            'pan_number' => 'nullable|string|max:30',
            'bank_name' => 'nullable|string|max:100',
            'bank_account_no' => 'nullable|string|max:50',
            'bank_ifsc' => 'nullable|string|max:30',
        ];
    }

    /**
     * Resolve the primary firm configured in Firm Settings, falling back to the first firm.
     */
    public static function primary(): ?self
    {
        $primaryId = Setting::get('primary_firm_id');
        if ($primaryId) {
            $firm = static::find($primaryId);
            if ($firm) {
                return $firm;
            }
        }

        return static::orderBy('id')->first();
    }

    public function bookings()
    {
        return $this->hasMany(Booking::class);
    }

    public function drivers()
    {
        return $this->hasMany(Driver::class);
    }
}
