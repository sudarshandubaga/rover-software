<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

class Booking extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'branch_id',
        'client_id',
        'booking_type_id',
        'base_price',
        'min_km_per_day',
        'rate_per_km',
        'night_charge',
        'night_allowance_amount',
        'vehicle_id',
        'driver_id',
        'firm_id',
        'from_place',
        'to_place',
        'from_date_time',
        'to_date_time',
        'start_km',
        'end_km',
        'toll_charge',
        'parking_charges',
        'border_taxes',
        'details',
        'driver_allowance',
        'base_discount',
        'extra_km_discount',
        'discount_amount',
        'gst_enabled',
        'gst_percent',
        'remarks',
        'department',
        'status',
        'public_token',
        'invoice_number',
        'invoice_date',
    ];

    protected $casts = [
        'parking_charges' => 'array',
        'border_taxes' => 'array',
        'details' => 'array',
        'driver_allowance' => 'boolean',
        'gst_enabled' => 'boolean',
        'gst_percent' => 'float',
        'base_price' => 'float',
        'min_km_per_day' => 'integer',
        'rate_per_km' => 'float',
        'night_charge' => 'float',
        'night_allowance_amount' => 'float',
        'base_discount' => 'float',
        'extra_km_discount' => 'float',
        'discount_amount' => 'float',
        'from_date_time' => 'datetime',
        'to_date_time' => 'datetime',
        'invoice_date' => 'date',
    ];

    protected $appends = [
        'public_url',
    ];

    protected static function booted(): void
    {
        static::creating(function ($booking) {
            if (empty($booking->public_token)) {
                $booking->public_token = Str::random(16);
            }
        });
    }

    public function getPublicUrlAttribute(): string
    {
        return url('/b/' . ($this->public_token ?: ''));
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function branch()
    {
        return $this->belongsTo(Branch::class);
    }

    public function vehicles()
    {
        return $this->hasMany(BookingVehicle::class)->orderBy('id');
    }

    public function client()
    {
        return $this->belongsTo(Client::class);
    }

    public function bookingType()
    {
        return $this->belongsTo(BookingType::class);
    }

    public function vehicle()
    {
        return $this->belongsTo(Vehicle::class);
    }

    public function driver()
    {
        return $this->belongsTo(Driver::class);
    }

    public function firm()
    {
        return $this->belongsTo(Firm::class);
    }

    public function receipts()
    {
        return $this->hasMany(Receipt::class);
    }

    /**
     * Compute booking bill breakdown. Supports per-booking rate overrides, row discounts,
     * and total discount. GST applies only to net package and extra-KM charges, never to
     * toll tax, parking charges, driver allowance, or border entry taxes.
     *
     * @return array<string, float|int|bool>
     */
    /**
     * Count night windows [22:00, 06:00 next day) strictly overlapped by the trip.
     */
    public function calculateTripNights(): int
    {
        if (! $this->from_date_time || ! $this->to_date_time) {
            return 0;
        }

        $startTs = $this->from_date_time->getTimestamp();
        $endTs = $this->to_date_time->getTimestamp();

        if ($endTs <= $startTs) {
            return 0;
        }

        $cursor = $this->from_date_time->copy()->startOfDay()->subDay();
        $lastDay = $this->to_date_time->copy()->startOfDay();
        $nights = 0;

        while ($cursor->lte($lastDay)) {
            $windowStartTs = $cursor->copy()->setTime(22, 0, 0)->getTimestamp();
            $windowEndTs = $cursor->copy()->addDay()->setTime(6, 0, 0)->getTimestamp();

            if ($startTs < $windowEndTs && $endTs > $windowStartTs) {
                $nights++;
            }

            $cursor->addDay();
        }

        return $nights;
    }

    public function calculateBilling(): array
    {
        $bType = $this->bookingType;
        $ratePerKm = (float) ($this->rate_per_km ?? $bType?->rate_per_km ?? 0);
        $minKmPerDay = (int) ($this->min_km_per_day ?? $bType?->min_km_per_day ?? 0);
        $nightCharge = (float) ($this->night_charge ?? $bType?->night_charge ?? 0);
        $basePrice = (float) ($this->base_price ?? $bType?->base_price ?? 0);

        $days = 1;
        if ($this->from_date_time && $this->to_date_time) {
            $diffHrs = max(1, ($this->to_date_time->getTimestamp() - $this->from_date_time->getTimestamp()) / 3600);
            $days = max(1, (int) ceil($diffHrs / 24));
        }
        $nights = $this->calculateTripNights();

        $startKm = (int) ($this->start_km ?? 0);
        $endKm = (int) ($this->end_km ?? 0);
        $distance = max(0, $endKm - $startKm);

        $grossBasePackageCost = round($basePrice * $days, 2);
        $baseDiscount = round(min(max(0.0, (float) ($this->base_discount ?? 0)), $grossBasePackageCost), 2);
        $basePackageCost = round(max(0.0, $grossBasePackageCost - $baseDiscount), 2);

        $packageKm = $minKmPerDay * $days;
        $extraKm = max(0, $distance - $packageKm);
        $grossExtraKmCost = round($extraKm * $ratePerKm, 2);
        $extraKmDiscount = round(min(max(0.0, (float) ($this->extra_km_discount ?? 0)), $grossExtraKmCost), 2);
        $extraKmCost = round(max(0.0, $grossExtraKmCost - $extraKmDiscount), 2);

        // Non-GST charges: toll tax, parking charges, driver allowance, border entry taxes
        $autoDriverAllow = $this->driver_allowance ? round($nightCharge * $nights, 2) : 0.0;
        $isManualDriverAllow = $this->driver_allowance && $this->night_allowance_amount !== null;
        $driverAllow = $isManualDriverAllow
            ? round(max(0.0, (float) $this->night_allowance_amount), 2)
            : $autoDriverAllow;
        $toll = round((float) ($this->toll_charge ?? 0), 2);
        $parking = round(collect($this->parking_charges ?? [])->sum(fn ($item) => (float) ($item['amount'] ?? 0)), 2);
        $border = round(collect($this->border_taxes ?? [])->sum(fn ($item) => (float) ($item['amount'] ?? 0)), 2);

        $rawTaxableSubtotal = round($basePackageCost + $extraKmCost, 2);
        $minBasePrice = round(max(0.0, (float) ($bType?->base_price ?? $basePrice)), 2);
        $minBaseAdjustment = $minBasePrice > 0 && $rawTaxableSubtotal < $minBasePrice
            ? round($minBasePrice - $rawTaxableSubtotal, 2)
            : 0.0;
        $minBaseApplied = $minBaseAdjustment > 0;

        $taxableSubtotal = round(max($minBasePrice, $rawTaxableSubtotal), 2);
        $nonTaxableCharges = round($driverAllow + $toll + $parking + $border, 2);
        $subtotal = round($taxableSubtotal + $nonTaxableCharges, 2);
        $rowDiscountTotal = round($baseDiscount + $extraKmDiscount, 2);

        $gstEnabled = $this->gst_enabled ?? true;
        $gstPercent = $gstEnabled ? max(0.0, (float) ($this->gst_percent ?? 5.0)) : 0.0;
        $totalGst = ($gstEnabled && $gstPercent > 0) ? round(($taxableSubtotal * $gstPercent) / 100, 2) : 0.0;
        $cgst = round($totalGst / 2, 2);
        $sgst = round($totalGst - $cgst, 2);

        $totalDiscount = round(max(0.0, (float) ($this->discount_amount ?? 0)), 2);
        $grandTotal = round(max($minBasePrice, ($subtotal + $totalGst) - $totalDiscount), 2);
        if ($minBasePrice > 0 && (($subtotal + $totalGst) - $totalDiscount) < $minBasePrice) {
            $minBaseApplied = true;
        }

        $paid = round((float) ($this->relationLoaded('receipts') ? $this->receipts->sum('amount') : $this->receipts()->sum('amount')), 2);

        $rawDetails = is_string($this->details)
            ? (json_decode($this->details, true) ?: [])
            : ($this->details ?: []);

        if (is_array($rawDetails) && count($rawDetails) > 0) {
            $summary = Quotation::summarizeItems($rawDetails, [
                'booking_type_id' => $this->booking_type_id,
                'bt_base_price' => (float) ($bType?->base_price ?? 0),
                'own_base_price' => $basePrice,
                'discount_amount' => (float) ($this->discount_amount ?? 0),
                'gst_enabled' => $this->gst_enabled ?? true,
                'gst_percent' => $this->gst_percent ?? 5.0,
                'fallback_total' => 0.0,
            ]);

            $items = $summary['items'];
            $baseRows = collect($items)->filter(function ($i) {
                $k = (string) ($i['row_key'] ?? '');
                return $k === 'base_package' || str_starts_with($k, 'veh_base_');
            });
            $extraRows = collect($items)->filter(function ($i) {
                $k = (string) ($i['row_key'] ?? '');
                return $k === 'extra_km' || str_starts_with($k, 'veh_extra_');
            });
            $driverRows = collect($items)->filter(function ($i) {
                $k = (string) ($i['row_key'] ?? '');
                return $k === 'driver_allowance' || str_starts_with($k, 'veh_driver_');
            });

            $grossBasePackageCost = round((float) $baseRows->sum('gross_amount'), 2);
            $baseDiscount = $baseRows->isNotEmpty()
                ? round((float) $baseRows->sum('discount'), 2)
                : round(max(0.0, (float) ($this->base_discount ?? 0)), 2);
            $basePackageCost = round((float) $baseRows->sum('base_amount'), 2);

            $grossExtraKmCost = round((float) $extraRows->sum('gross_amount'), 2);
            $extraKmDiscount = $extraRows->isNotEmpty()
                ? round((float) $extraRows->sum('discount'), 2)
                : round(max(0.0, (float) ($this->extra_km_discount ?? 0)), 2);
            $extraKmCost = round((float) $extraRows->sum('base_amount'), 2);

            $autoDriverAllow = $this->driver_allowance ? round($nightCharge * $nights, 2) : 0.0;
            $driverAllow = round((float) $driverRows->sum('base_amount'), 2);
            $isManualDriverAllow = $driverRows->isNotEmpty() && (
                $this->night_allowance_amount !== null ||
                abs($driverAllow - $autoDriverAllow) > 0.01
            );

            $toll = round(collect($items)->filter(fn ($i) => ($i['row_key'] ?? '') === 'toll_tax' || str_contains(strtolower($i['description'] ?? ''), 'toll'))->sum('base_amount'), 2);
            $parking = round(collect($items)->filter(fn ($i) => str_starts_with((string) ($i['row_key'] ?? ''), 'parking') || str_contains(strtolower($i['description'] ?? ''), 'parking'))->sum('base_amount'), 2);
            $border = round(collect($items)->filter(fn ($i) => str_starts_with((string) ($i['row_key'] ?? ''), 'border') || str_contains(strtolower($i['description'] ?? ''), 'border'))->sum('base_amount'), 2);

            $taxableSubtotal = round(collect($summary['breakdown'])->sum('taxable_amount'), 2);
            $nonTaxableCharges = round(max(0.0, $summary['subtotal'] - $taxableSubtotal), 2);
            $subtotal = $summary['subtotal'];
            $totalGst = $summary['gst_total'];
            $cgst = round($totalGst / 2, 2);
            $sgst = round($totalGst - $cgst, 2);
            $gstPercent = count($summary['breakdown']) === 1
                ? (float) $summary['breakdown'][0]['rate']
                : (float) ($this->gst_percent ?? 5.0);
            $gstEnabled = $totalGst > 0 || (bool) ($this->gst_enabled ?? false);
            $grandTotal = $summary['grand_total'];
            $balance = round($grandTotal - $paid, 2);

            return [
                'hasLineItems' => true,
                'items' => $items,
                'breakdown' => $summary['breakdown'],
                'days' => $days,
                'nights' => $nights,
                'distance' => $distance,
                'basePrice' => $basePrice,
                'minBasePrice' => $summary['min_base_price'],
                'minBaseAdjustment' => $summary['min_base_adjustment'],
                'minBaseApplied' => $summary['min_base_applied'],
                'minKmPerDay' => $minKmPerDay,
                'ratePerKm' => $ratePerKm,
                'nightCharge' => $nightCharge,
                'grossBasePackageCost' => $grossBasePackageCost,
                'baseDiscount' => $baseDiscount,
                'basePackageCost' => $basePackageCost,
                'packageKm' => $packageKm,
                'extraKm' => $extraKm,
                'grossExtraKmCost' => $grossExtraKmCost,
                'extraKmDiscount' => $extraKmDiscount,
                'extraKmCost' => $extraKmCost,
                'rowDiscountTotal' => $summary['row_discount_total'],
                'totalDiscount' => $summary['total_discount'],
                'autoDriverAllow' => $autoDriverAllow,
                'isManualDriverAllow' => (bool) $isManualDriverAllow,
                'driverAllow' => $driverAllow,
                'toll' => $toll,
                'parking' => $parking,
                'border' => $border,
                'taxableSubtotal' => $taxableSubtotal,
                'nonTaxableCharges' => $nonTaxableCharges,
                'subtotal' => $subtotal,
                'gstEnabled' => $gstEnabled,
                'gstPercent' => $gstPercent,
                'totalGst' => $totalGst,
                'cgst' => $cgst,
                'sgst' => $sgst,
                'grandTotal' => $grandTotal,
                'paid' => $paid,
                'balance' => $balance,
            ];
        }

        $balance = round($grandTotal - $paid, 2);

        $legacyItems = [
            [
                'row_key' => 'base_package',
                'description' => ($bType?->name ?: 'Local') . " Package (Min {$packageKm} KM)",
                'qty' => $days,
                'rate' => $basePrice,
                'discount' => $baseDiscount,
                'gross_amount' => $grossBasePackageCost,
                'has_gst' => (bool) ($gstEnabled && $gstPercent > 0),
                'gst_percent' => ($gstEnabled && $gstPercent > 0) ? $gstPercent : 0.0,
                'base_amount' => $basePackageCost,
                'gst_amount' => ($gstEnabled && $gstPercent > 0) ? round(($basePackageCost * $gstPercent) / 100, 2) : 0.0,
                'amount' => ($gstEnabled && $gstPercent > 0) ? round($basePackageCost + (($basePackageCost * $gstPercent) / 100), 2) : $basePackageCost,
            ],
        ];
        if ($extraKm > 0) {
            $legacyItems[] = [
                'row_key' => 'extra_km',
                'description' => "Extra Distance Charges ({$extraKm} KM)",
                'qty' => $extraKm,
                'rate' => $ratePerKm,
                'discount' => $extraKmDiscount,
                'gross_amount' => $grossExtraKmCost,
                'has_gst' => (bool) ($gstEnabled && $gstPercent > 0),
                'gst_percent' => ($gstEnabled && $gstPercent > 0) ? $gstPercent : 0.0,
                'base_amount' => $extraKmCost,
                'gst_amount' => ($gstEnabled && $gstPercent > 0) ? round(($extraKmCost * $gstPercent) / 100, 2) : 0.0,
                'amount' => ($gstEnabled && $gstPercent > 0) ? round($extraKmCost + (($extraKmCost * $gstPercent) / 100), 2) : $extraKmCost,
            ];
        }
        if ($driverAllow > 0) {
            $legacyItems[] = [
                'row_key' => 'driver_allowance',
                'description' => 'Driver Night Allowance',
                'qty' => $isManualDriverAllow ? 1 : $nights,
                'rate' => $isManualDriverAllow ? $driverAllow : $nightCharge,
                'discount' => 0.0,
                'gross_amount' => $driverAllow,
                'has_gst' => false,
                'gst_percent' => 0.0,
                'base_amount' => $driverAllow,
                'gst_amount' => 0.0,
                'amount' => $driverAllow,
            ];
        }
        if ($toll > 0) {
            $legacyItems[] = [
                'row_key' => 'toll_tax',
                'description' => 'Static Toll charges',
                'qty' => 1,
                'rate' => $toll,
                'discount' => 0.0,
                'gross_amount' => $toll,
                'has_gst' => false,
                'gst_percent' => 0.0,
                'base_amount' => $toll,
                'gst_amount' => 0.0,
                'amount' => $toll,
            ];
        }
        foreach ($this->parking_charges ?? [] as $item) {
            $amt = round((float) ($item['amount'] ?? 0), 2);
            $legacyItems[] = [
                'description' => 'Parking Fee at ' . ($item['location'] ?? 'Site'),
                'qty' => 1,
                'rate' => $amt,
                'discount' => 0.0,
                'gross_amount' => $amt,
                'has_gst' => false,
                'gst_percent' => 0.0,
                'base_amount' => $amt,
                'gst_amount' => 0.0,
                'amount' => $amt,
            ];
        }
        foreach ($this->border_taxes ?? [] as $item) {
            $amt = round((float) ($item['amount'] ?? 0), 2);
            $legacyItems[] = [
                'description' => 'State entry border tax - ' . ($item['state_name'] ?? 'Border'),
                'qty' => 1,
                'rate' => $amt,
                'discount' => 0.0,
                'gross_amount' => $amt,
                'has_gst' => false,
                'gst_percent' => 0.0,
                'base_amount' => $amt,
                'gst_amount' => 0.0,
                'amount' => $amt,
            ];
        }

        $legacyBreakdown = [];
        if ($gstEnabled && $gstPercent > 0 && $taxableSubtotal > 0) {
            $legacyBreakdown[] = [
                'rate' => $gstPercent,
                'rate_label' => rtrim(rtrim(number_format($gstPercent, 2, '.', ''), '0'), '.'),
                'taxable_amount' => $taxableSubtotal,
                'gst_amount' => $totalGst,
            ];
        }

        return [
            'hasLineItems' => false,
            'items' => $legacyItems,
            'breakdown' => $legacyBreakdown,
            'days' => $days,
            'nights' => $nights,
            'distance' => $distance,
            'basePrice' => $basePrice,
            'minBasePrice' => $minBasePrice,
            'minBaseAdjustment' => $minBaseAdjustment,
            'minBaseApplied' => $minBaseApplied,
            'minKmPerDay' => $minKmPerDay,
            'ratePerKm' => $ratePerKm,
            'nightCharge' => $nightCharge,
            'grossBasePackageCost' => $grossBasePackageCost,
            'baseDiscount' => $baseDiscount,
            'basePackageCost' => $basePackageCost,
            'packageKm' => $packageKm,
            'extraKm' => $extraKm,
            'grossExtraKmCost' => $grossExtraKmCost,
            'extraKmDiscount' => $extraKmDiscount,
            'extraKmCost' => $extraKmCost,
            'rowDiscountTotal' => $rowDiscountTotal,
            'totalDiscount' => $totalDiscount,
            'autoDriverAllow' => $autoDriverAllow,
            'isManualDriverAllow' => $isManualDriverAllow,
            'driverAllow' => $driverAllow,
            'toll' => $toll,
            'parking' => $parking,
            'border' => $border,
            'taxableSubtotal' => $taxableSubtotal,
            'nonTaxableCharges' => $nonTaxableCharges,
            'subtotal' => $subtotal,
            'gstEnabled' => (bool) $gstEnabled,
            'gstPercent' => $gstPercent,
            'totalGst' => $totalGst,
            'cgst' => $cgst,
            'sgst' => $sgst,
            'grandTotal' => $grandTotal,
            'paid' => $paid,
            'balance' => $balance,
        ];
    }
}
