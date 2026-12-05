<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

class Quotation extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'branch_id',
        'lead_id',
        'booking_type_id',
        'from_place',
        'to_place',
        'from_date_time',
        'to_date_time',
        'estimated_work',
        'estimated_km',
        'estimated_toll_tax',
        'estimated_border_tax',
        'base_price',
        'min_km_per_day',
        'rate_per_km',
        'night_charge',
        'driver_allowance',
        'quotation_number',
        'public_token',
        'date',
        'total_amount',
        'discount_amount',
        'gst_enabled',
        'gst_percent',
        'details',
        'status',
    ];

    protected $casts = [
        'details' => 'array',
        'date' => 'date',
        'from_date_time' => 'datetime',
        'to_date_time' => 'datetime',
        'driver_allowance' => 'boolean',
        'gst_enabled' => 'boolean',
        'gst_percent' => 'float',
        'discount_amount' => 'float',
        'base_price' => 'float',
        'rate_per_km' => 'float',
        'night_charge' => 'float',
        'estimated_km' => 'integer',
        'estimated_toll_tax' => 'float',
        'estimated_border_tax' => 'float',
        'min_km_per_day' => 'integer',
    ];

    protected $appends = [
        'public_url',
        'subtotal_amount',
        'gst_amount',
    ];

    protected static function booted(): void
    {
        static::creating(function ($quotation) {
            if (empty($quotation->public_token)) {
                $quotation->public_token = Str::random(16);
            }
        });
    }

    public function getPublicUrlAttribute(): string
    {
        return url('/q/' . ($this->public_token ?: ''));
    }

    public function getSubtotalAmountAttribute(): float
    {
        return $this->taxSummary()['subtotal'];
    }

    public function getGstAmountAttribute(): float
    {
        return $this->taxSummary()['gst_total'];
    }

    /**
     * Normalize quotation line items with row discount, GST percent, GST amount, base amount, and line total.
     *
     * @param  array<int, mixed>  $rawDetails
     * @return array<int, array<string, mixed>>
     */
    public static function normalizeDetails(array $rawDetails): array
    {
        $normalized = [];

        foreach ($rawDetails as $item) {
            if (!is_array($item)) {
                continue;
            }

            $qty = (float) ($item['qty'] ?? 1);
            $rate = (float) ($item['rate'] ?? 0);
            $computedGross = round($qty * $rate, 2);

            $hasExplicitGstFlag = array_key_exists('has_gst', $item);
            $hasExplicitGstPercent = array_key_exists('gst_percent', $item)
                && $item['gst_percent'] !== ''
                && $item['gst_percent'] !== null;
            $rawGstPercent = $hasExplicitGstPercent ? max(0.0, (float) $item['gst_percent']) : 0.0;

            $hasGst = $hasExplicitGstFlag
                ? (bool) $item['has_gst']
                : ($rawGstPercent > 0);

            $gstPercent = $hasGst ? round($rawGstPercent, 2) : 0.0;
            if ($gstPercent <= 0) {
                $hasGst = false;
                $gstPercent = 0.0;
            }

            $hasDiscount = array_key_exists('discount', $item) && $item['discount'] !== '' && $item['discount'] !== null;

            // Preserve legacy items where rate is 0 and only amount was stored without discount/GST metadata
            if ($computedGross == 0.0 && !$hasExplicitGstFlag && !$hasExplicitGstPercent && !$hasDiscount && isset($item['amount'])) {
                $grossAmount = round((float) $item['amount'], 2);
            } else {
                $grossAmount = $computedGross;
            }

            $discount = $hasDiscount ? round(max(0.0, (float) $item['discount']), 2) : 0.0;
            $discount = min($discount, $grossAmount);
            $baseAmount = round(max(0.0, $grossAmount - $discount), 2);

            $gstAmount = $hasGst ? round(($baseAmount * $gstPercent) / 100, 2) : 0.0;
            $amount = round($baseAmount + $gstAmount, 2);

            $entry = [
                'description' => (string) ($item['description'] ?? 'Tour Service'),
                'qty' => $qty,
                'rate' => round($rate, 2),
                'discount' => $discount,
                'gross_amount' => $grossAmount,
                'has_gst' => $hasGst,
                'gst_percent' => $gstPercent,
                'base_amount' => $baseAmount,
                'gst_amount' => $gstAmount,
                'amount' => $amount,
            ];

            if (!empty($item['row_key'])) {
                $entry['row_key'] = (string) $item['row_key'];
            }

            $normalized[] = $entry;
        }

        return $normalized;
    }

    /**
     * Summarize normalized line items with row/total discounts, minimum base price floor,
     * and rate-wise GST breakdown for quotations and bookings.
     *
     * @param  array<int, mixed>  $rawDetails
     * @param  array<string, mixed>  $options
     * @return array<string, mixed>
     */
    public static function summarizeItems(array $rawDetails, array $options = []): array
    {
        $items = static::normalizeDetails($rawDetails);

        $grossSubtotal = 0.0;
        $rowDiscountTotal = 0.0;
        $subtotal = 0.0;
        $gstTotal = 0.0;
        $itemsTotal = 0.0;
        $breakdown = [];

        foreach ($items as $item) {
            $grossSubtotal += $item['gross_amount'];
            $rowDiscountTotal += $item['discount'];
            $subtotal += $item['base_amount'];
            $gstTotal += $item['gst_amount'];
            $itemsTotal += $item['amount'];

            if ($item['has_gst'] && $item['gst_percent'] > 0) {
                $rateKey = rtrim(rtrim(number_format($item['gst_percent'], 2, '.', ''), '0'), '.');
                if (!isset($breakdown[$rateKey])) {
                    $breakdown[$rateKey] = [
                        'rate' => $item['gst_percent'],
                        'rate_label' => $rateKey,
                        'taxable_amount' => 0.0,
                        'gst_amount' => 0.0,
                    ];
                }
                $breakdown[$rateKey]['taxable_amount'] = round($breakdown[$rateKey]['taxable_amount'] + $item['base_amount'], 2);
                $breakdown[$rateKey]['gst_amount'] = round($breakdown[$rateKey]['gst_amount'] + $item['gst_amount'], 2);
            }
        }

        $totalDiscount = round(max(0.0, (float) ($options['discount_amount'] ?? 0)), 2);

        $hasBookingType = !empty($options['booking_type_id']);
        $btBase = (float) ($options['bt_base_price'] ?? 0);
        $ownBase = (float) ($options['own_base_price'] ?? 0);
        $minBasePrice = $hasBookingType
            ? round(max(0.0, $btBase > 0 ? $btBase : $ownBase), 2)
            : 0.0;

        $tripChargeTotal = 0.0;
        $hasTripKeys = collect($items)->contains(function ($i) {
            $key = (string) ($i['row_key'] ?? '');
            return in_array($key, ['base_package', 'extra_km'], true)
                || str_starts_with($key, 'veh_base_')
                || str_starts_with($key, 'veh_extra_');
        });
        foreach ($items as $item) {
            $key = (string) ($item['row_key'] ?? '');
            if ($hasTripKeys) {
                if (
                    in_array($key, ['base_package', 'extra_km'], true)
                    || str_starts_with($key, 'veh_base_')
                    || str_starts_with($key, 'veh_extra_')
                ) {
                    $tripChargeTotal += $item['base_amount'];
                }
            } else {
                $desc = strtolower((string) ($item['description'] ?? ''));
                if (!str_contains($desc, 'toll') && !str_contains($desc, 'parking') && !str_contains($desc, 'border') && !str_contains($desc, 'driver')) {
                    $tripChargeTotal += $item['base_amount'];
                }
            }
        }
        $tripChargeTotal = round($tripChargeTotal, 2);

        $minBaseAdjustment = 0.0;
        $minBaseApplied = false;
        if ($minBasePrice > 0 && count($items) > 0 && $tripChargeTotal < $minBasePrice) {
            $minBaseAdjustment = round($minBasePrice - $tripChargeTotal, 2);
            $minBaseApplied = true;
            $subtotal = round($subtotal + $minBaseAdjustment, 2);

            $basePackageRow = collect($items)->first(fn ($i) => ($i['row_key'] ?? null) === 'base_package');
            $gstEnabled = $basePackageRow
                ? (bool) ($basePackageRow['has_gst'] ?? false)
                : (bool) ($options['gst_enabled'] ?? true);
            $defaultRate = $gstEnabled
                ? max(0.0, (float) ($basePackageRow['gst_percent'] ?? $options['gst_percent'] ?? 5.0))
                : 0.0;
            if ($defaultRate > 0) {
                $adjGst = round(($minBaseAdjustment * $defaultRate) / 100, 2);
                $gstTotal = round($gstTotal + $adjGst, 2);
                $itemsTotal = round($itemsTotal + $minBaseAdjustment + $adjGst, 2);

                $rateKey = rtrim(rtrim(number_format($defaultRate, 2, '.', ''), '0'), '.');
                if (!isset($breakdown[$rateKey])) {
                    $breakdown[$rateKey] = [
                        'rate' => $defaultRate,
                        'rate_label' => $rateKey,
                        'taxable_amount' => 0.0,
                        'gst_amount' => 0.0,
                    ];
                }
                $breakdown[$rateKey]['taxable_amount'] = round($breakdown[$rateKey]['taxable_amount'] + $minBaseAdjustment, 2);
                $breakdown[$rateKey]['gst_amount'] = round($breakdown[$rateKey]['gst_amount'] + $adjGst, 2);
            } else {
                $itemsTotal = round($itemsTotal + $minBaseAdjustment, 2);
            }
        }

        if (count($items) === 0) {
            $grandTotal = round(max($minBasePrice, (float) ($options['fallback_total'] ?? 0)), 2);
            $subtotal = $grandTotal;
            $grossSubtotal = $grandTotal;
        } else {
            $grandTotal = round(max($minBasePrice, $itemsTotal - $totalDiscount), 2);
            if ($minBasePrice > 0 && ($itemsTotal - $totalDiscount) < $minBasePrice) {
                $minBaseApplied = true;
            }
        }

        uksort($breakdown, fn ($a, $b) => (float) $a <=> (float) $b);

        return [
            'items' => $items,
            'gross_subtotal' => round($grossSubtotal, 2),
            'row_discount_total' => round($rowDiscountTotal, 2),
            'min_base_price' => $minBasePrice,
            'min_base_adjustment' => $minBaseAdjustment,
            'min_base_applied' => $minBaseApplied,
            'subtotal' => round($subtotal, 2),
            'gst_total' => round($gstTotal, 2),
            'total_discount' => $totalDiscount,
            'grand_total' => $grandTotal,
            'breakdown' => array_values($breakdown),
        ];
    }

    /**
     * Compute normalized items, row/total discounts, subtotal, per-rate GST breakdown, total GST, and grand total.
     *
     * @return array<string, mixed>
     */
    public function taxSummary(): array
    {
        $rawDetails = is_string($this->details)
            ? (json_decode($this->details, true) ?: [])
            : ($this->details ?: []);

        return static::summarizeItems(is_array($rawDetails) ? $rawDetails : [], [
            'booking_type_id' => $this->booking_type_id,
            'bt_base_price' => (float) ($this->bookingType?->base_price ?? 0),
            'own_base_price' => (float) ($this->base_price ?? 0),
            'discount_amount' => (float) ($this->discount_amount ?? 0),
            'gst_enabled' => $this->gst_enabled ?? true,
            'gst_percent' => $this->gst_percent ?? 5.0,
            'fallback_total' => (float) ($this->total_amount ?? 0),
        ]);
    }

    public function vehicles()
    {
        return $this->hasMany(QuotationVehicle::class)->orderBy('id');
    }

    public function bookingType()
    {
        return $this->belongsTo(BookingType::class);
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function branch()
    {
        return $this->belongsTo(Branch::class);
    }

    public function lead()
    {
        return $this->belongsTo(Lead::class);
    }
}
