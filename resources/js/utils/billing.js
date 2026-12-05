export function toLocalDateTimeInputValue(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function resolveVehicleRatesForBookingType(bookingType, vehicleType = null, vehicleId = null) {
    const bt = bookingType || {};
    const typeRatesList = Array.isArray(bt.vehicle_type_rates) ? bt.vehicle_type_rates : [];
    const matchedByType = vehicleType
        ? typeRatesList.find(
              (r) => String(r.vehicle_type || '').trim().toLowerCase() === String(vehicleType).trim().toLowerCase()
          )
        : null;

    const ratesList = Array.isArray(bt.vehicle_rates) ? bt.vehicle_rates : [];
    const matchedById = !matchedByType && vehicleId
        ? ratesList.find((r) => String(r.vehicle_id) === String(vehicleId))
        : null;

    const matched = matchedByType || matchedById;

    return {
        base_price: Number(matched?.base_price ?? bt.base_price ?? 0),
        min_km_per_day: Number(matched?.min_km_per_day ?? bt.min_km_per_day ?? 0),
        rate_per_km: Number(matched?.rate_per_km ?? bt.rate_per_km ?? 0),
        night_charge: Number(matched?.night_charge ?? bt.night_charge ?? 0),
    };
}

export function createVehicleRow({
    vehicleType = 'SUV',
    vehicle = null,
    bookingType = null,
    fromDateTime = '',
    toDateTime = '',
    quantity = 1,
    useSameSchedule = true,
} = {}) {
    const resolvedType = vehicleType || vehicle?.type || 'SUV';
    const rates = resolveVehicleRatesForBookingType(bookingType, resolvedType, vehicle?.id);
    const nights = calculateTripNights(fromDateTime, toDateTime);
    const label = vehicle
        ? `${vehicle.brand ? vehicle.brand + ' ' : ''}${vehicle.model}`
        : '';

    return {
        vehicle_id: vehicle?.id || '',
        vehicle_type: resolvedType,
        vehicle_label: label,
        quantity: Math.max(1, Number(quantity || 1)),
        use_same_schedule: useSameSchedule,
        from_date_time: fromDateTime,
        to_date_time: toDateTime,
        base_price: rates.base_price,
        min_km_per_day: rates.min_km_per_day,
        rate_per_km: rates.rate_per_km,
        night_charge: rates.night_charge,
        estimated_km: '',
        start_km: '',
        end_km: '',
        driver_id: '',
        driver_allowance: nights > 0,
        night_allowance_amount: null,
    };
}

export function normalizeVehicleRowsForForm(rawVehicles = [], tripFromDateTime = '', tripToDateTime = '') {
    return (Array.isArray(rawVehicles) ? rawVehicles : []).map((v) => ({
        vehicle_id: v.vehicle_id || '',
        vehicle_type: v.vehicle_type || v.vehicle?.type || '',
        vehicle_label:
            v.vehicle_label ||
            (v.vehicle ? `${v.vehicle.brand ? v.vehicle.brand + ' ' : ''}${v.vehicle.model}` : ''),
        quantity: Math.max(1, Number(v.quantity || 1)),
        use_same_schedule: v.use_same_schedule !== undefined ? Boolean(v.use_same_schedule) : true,
        from_date_time: v.from_date_time
            ? String(v.from_date_time).replace(' ', 'T').slice(0, 16)
            : tripFromDateTime,
        to_date_time: v.to_date_time
            ? String(v.to_date_time).replace(' ', 'T').slice(0, 16)
            : tripToDateTime,
        base_price: v.base_price ?? 0,
        min_km_per_day: v.min_km_per_day ?? 0,
        rate_per_km: v.rate_per_km ?? 0,
        night_charge: v.night_charge ?? 0,
        estimated_km: v.estimated_km ?? '',
        start_km: v.start_km ?? '',
        end_km: v.end_km ?? '',
        driver_id: v.driver_id || '',
        driver_allowance: Boolean(v.driver_allowance),
        night_allowance_amount: v.night_allowance_amount ?? null,
    }));
}

export function createEmptyLineItem(hasGst = true, gstPercent = 5, description = '', extra = {}) {
    const enabled = Boolean(hasGst);
    const pct = enabled ? Number(gstPercent ?? 5) : 0;
    return {
        description,
        qty: 1,
        rate: 0,
        discount: 0,
        has_gst: enabled,
        gst_percent: pct,
        last_gst_percent: pct > 0 ? pct : 5,
        gross_amount: 0,
        base_amount: 0,
        gst_amount: 0,
        amount: 0,
        ...extra,
    };
}

export const round2 = (value) =>
    Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

export const formatCurrency = (value) =>
    Number(value || 0).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

export const formatRateLabel = (rate) =>
    Number(rate || 0)
        .toFixed(2)
        .replace(/\.00$/, '')
        .replace(/(\.\d)0$/, '$1');

function parseWallClockDateTime(value) {
    if (!value) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }
    const str = String(value).trim();
    const match = str.match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/
    );
    if (match) {
        const [, year, month, day, hour = '00', minute = '00', second = '00'] = match;
        return new Date(
            Number(year),
            Number(month) - 1,
            Number(day),
            Number(hour),
            Number(minute),
            Number(second),
            0
        );
    }
    const fallback = new Date(str);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
}

function dayEpochNumber(date) {
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

export function calculateTripDays(fromDateTime, toDateTime) {
    const start = parseWallClockDateTime(fromDateTime);
    const end = parseWallClockDateTime(toDateTime);
    if (!start || !end) return 1;
    const diffHrs = Math.max(1, (end - start) / (1000 * 60 * 60));
    return Math.max(1, Math.ceil(diffHrs / 24));
}

/**
 * Count night windows [22:00, 06:00 next day) strictly overlapped by the trip.
 */
export function calculateTripNights(fromDateTime, toDateTime) {
    const start = parseWallClockDateTime(fromDateTime);
    const end = parseWallClockDateTime(toDateTime);
    if (!start || !end) return 0;

    const startMs = start.getTime();
    const endMs = end.getTime();
    if (endMs <= startMs) return 0;

    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0, 0);
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 0, 0, 0, 0);
    const spanDays = dayEpochNumber(endDay) - dayEpochNumber(startDay);

    const overlapsNight = (dayDate) => {
        const windowStartMs = new Date(
            dayDate.getFullYear(),
            dayDate.getMonth(),
            dayDate.getDate(),
            22,
            0,
            0,
            0
        ).getTime();
        const windowEndMs = new Date(
            dayDate.getFullYear(),
            dayDate.getMonth(),
            dayDate.getDate() + 1,
            6,
            0,
            0,
            0
        ).getTime();
        return startMs < windowEndMs && endMs > windowStartMs;
    };

    if (spanDays <= 3) {
        let nights = 0;
        for (let offset = -1; offset <= spanDays; offset += 1) {
            const d = new Date(
                startDay.getFullYear(),
                startDay.getMonth(),
                startDay.getDate() + offset,
                0,
                0,
                0,
                0
            );
            if (overlapsNight(d)) nights += 1;
        }
        return nights;
    }

    let nights = Math.max(0, spanDays - 1);
    const boundaryOffsets = [-1, 0];
    boundaryOffsets.forEach((offset) => {
        const d = new Date(
            startDay.getFullYear(),
            startDay.getMonth(),
            startDay.getDate() + offset,
            0,
            0,
            0,
            0
        );
        if (overlapsNight(d)) nights += 1;
    });
    if (overlapsNight(endDay)) nights += 1;

    return nights;
}

export function parseDetailsArray(rawDetails) {
    if (Array.isArray(rawDetails)) return rawDetails;
    if (typeof rawDetails === 'string') {
        try {
            const parsed = JSON.parse(rawDetails);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

/**
 * Normalize and compute a single quotation line item with row discount and per-row GST.
 */
export function computeQuoteItem(item, { preserveRaw = false } = {}) {
    const qtyNum = Number(item.qty || 0);
    const rateNum = Number(item.rate || 0);
    const hasExplicitFlag = item.has_gst !== undefined;
    const hasExplicitPercent =
        item.gst_percent !== undefined && item.gst_percent !== '' && item.gst_percent !== null;
    const rawPercentNum = hasExplicitPercent ? Math.max(0, Number(item.gst_percent || 0)) : 0;

    const hasGst = hasExplicitFlag ? Boolean(item.has_gst) : rawPercentNum > 0;
    const effectiveGstPercent = hasGst ? round2(rawPercentNum) : 0;

    const hasExplicitDiscount =
        item.discount !== undefined && item.discount !== '' && item.discount !== null;
    const computedGross = round2(qtyNum * rateNum);
    const grossAmount =
        computedGross === 0 &&
        !hasExplicitFlag &&
        !hasExplicitPercent &&
        !hasExplicitDiscount &&
        Number(item.amount) > 0
            ? round2(item.amount)
            : computedGross;

    const rawDiscountNum = hasExplicitDiscount ? Math.max(0, Number(item.discount || 0)) : 0;
    const discountNum = round2(Math.min(rawDiscountNum, grossAmount));
    const baseAmount = round2(Math.max(0, grossAmount - discountNum));

    const gstAmount =
        hasGst && effectiveGstPercent > 0 ? round2((baseAmount * effectiveGstPercent) / 100) : 0;
    const amount = round2(baseAmount + gstAmount);

    return {
        ...item,
        description: item.description ?? '',
        qty: preserveRaw ? (item.qty ?? '') : qtyNum,
        rate: preserveRaw ? (item.rate ?? '') : round2(rateNum),
        discount: preserveRaw ? (item.discount ?? '') : discountNum,
        gross_amount: grossAmount,
        has_gst: hasGst,
        gst_percent: preserveRaw
            ? hasGst
                ? (item.gst_percent ?? '')
                : 0
            : hasGst
              ? effectiveGstPercent
              : 0,
        last_gst_percent:
            effectiveGstPercent > 0
                ? effectiveGstPercent
                : Number(item.last_gst_percent) > 0
                  ? Number(item.last_gst_percent)
                  : 5,
        effective_gst_percent: effectiveGstPercent,
        effective_discount: discountNum,
        base_amount: baseAmount,
        gst_amount: gstAmount,
        amount,
    };
}

/**
 * Summarize quotation items including row discounts, minimum base price floor,
 * total discount, and rate-wise GST breakdown.
 */
export function summarizeQuotation(
    rawDetails,
    fallbackTotal = 0,
    totalDiscountInput = 0,
    options = {}
) {
    const items = parseDetailsArray(rawDetails).map((item) => computeQuoteItem(item));
    const totalDiscount = round2(Math.max(0, Number(totalDiscountInput || 0)));

    const { bookingType = null, bookingTypeId = null, basePrice = 0, gstEnabled = true, gstPercent = 5 } = options || {};
    const hasBookingType = Boolean(bookingTypeId || bookingType?.id);
    const btBase = Number(bookingType?.base_price ?? 0);
    const ownBase = Number(basePrice || 0);
    const minBasePrice = hasBookingType
        ? round2(Math.max(0, btBase > 0 ? btBase : ownBase))
        : 0;

    if (items.length === 0) {
        const total = round2(Math.max(minBasePrice, Number(fallbackTotal || 0)));
        return {
            items: [],
            grossSubtotal: total,
            rowDiscountTotal: 0,
            minBasePrice,
            minBaseAdjustment: 0,
            minBaseApplied: false,
            subtotal: total,
            gstTotal: 0,
            totalDiscount,
            grandTotal: total,
            breakdown: [],
        };
    }

    let grossSubtotal = 0;
    let rowDiscountTotal = 0;
    let subtotal = 0;
    let gstTotal = 0;
    let itemsTotal = 0;
    let tripChargeTotal = 0;
    const rateMap = new Map();
    const hasTripKeys = items.some((i) => {
        const key = String(i.row_key || '');
        return key === 'base_package' || key === 'extra_km' || key.startsWith('veh_base_') || key.startsWith('veh_extra_');
    });

    items.forEach((item) => {
        grossSubtotal += item.gross_amount;
        rowDiscountTotal += item.effective_discount;
        subtotal += item.base_amount;
        gstTotal += item.gst_amount;
        itemsTotal += item.amount;

        if (hasTripKeys) {
            const key = String(item.row_key || '');
            if (key === 'base_package' || key === 'extra_km' || key.startsWith('veh_base_') || key.startsWith('veh_extra_')) {
                tripChargeTotal += item.base_amount;
            }
        } else {
            const desc = String(item.description || '').toLowerCase();
            if (
                !desc.includes('toll') &&
                !desc.includes('parking') &&
                !desc.includes('border') &&
                !desc.includes('driver')
            ) {
                tripChargeTotal += item.base_amount;
            }
        }

        if (item.has_gst && item.effective_gst_percent > 0) {
            const label = formatRateLabel(item.effective_gst_percent);
            const existing = rateMap.get(label) || {
                rate: item.effective_gst_percent,
                rateLabel: label,
                taxableAmount: 0,
                gstAmount: 0,
            };
            existing.taxableAmount = round2(existing.taxableAmount + item.base_amount);
            existing.gstAmount = round2(existing.gstAmount + item.gst_amount);
            rateMap.set(label, existing);
        }
    });

    tripChargeTotal = round2(tripChargeTotal);

    let minBaseAdjustment = 0;
    let minBaseApplied = false;
    if (minBasePrice > 0 && tripChargeTotal < minBasePrice) {
        minBaseAdjustment = round2(minBasePrice - tripChargeTotal);
        minBaseApplied = true;
        subtotal = round2(subtotal + minBaseAdjustment);

        const basePackageRow = items.find((i) => i.row_key === 'base_package');
        const effectiveGstEnabled = basePackageRow ? Boolean(basePackageRow.has_gst) : Boolean(gstEnabled);
        const effectiveRate = effectiveGstEnabled
            ? Math.max(0, Number(basePackageRow?.effective_gst_percent ?? gstPercent ?? 5))
            : 0;

        if (effectiveRate > 0) {
            const adjGst = round2((minBaseAdjustment * effectiveRate) / 100);
            gstTotal = round2(gstTotal + adjGst);
            itemsTotal = round2(itemsTotal + minBaseAdjustment + adjGst);

            const label = formatRateLabel(effectiveRate);
            const existing = rateMap.get(label) || {
                rate: effectiveRate,
                rateLabel: label,
                taxableAmount: 0,
                gstAmount: 0,
            };
            existing.taxableAmount = round2(existing.taxableAmount + minBaseAdjustment);
            existing.gstAmount = round2(existing.gstAmount + adjGst);
            rateMap.set(label, existing);
        } else {
            itemsTotal = round2(itemsTotal + minBaseAdjustment);
        }
    }

    const breakdown = Array.from(rateMap.values()).sort((a, b) => a.rate - b.rate);
    const grandTotal = round2(Math.max(minBasePrice, itemsTotal - totalDiscount));
    if (minBasePrice > 0 && itemsTotal - totalDiscount < minBasePrice) {
        minBaseApplied = true;
    }

    return {
        items,
        grossSubtotal: round2(grossSubtotal),
        rowDiscountTotal: round2(rowDiscountTotal),
        minBasePrice,
        minBaseAdjustment,
        minBaseApplied,
        subtotal: round2(subtotal),
        gstTotal: round2(gstTotal),
        totalDiscount,
        grandTotal,
        breakdown,
    };
}

/**
 * Sync BookingType-driven rows (package, extra KM, driver allowance) inside quotation details
 * while preserving user-entered discounts, custom GST settings, and manual rows (e.g. toll/parking).
 */
export function syncBookingTypeQuoteItems(
    formState,
    bookingTypes,
    { resetGstToForm = false, preserveNightQty = true, isBooking = false, forceDistanceSync = false } = {}
) {
    const systemKeys = isBooking
        ? ['base_package', 'extra_km', 'driver_allowance']
        : ['base_package', 'extra_km', 'driver_allowance', 'toll_tax', 'border_tax'];

    const isSystemKey = (key) =>
        Boolean(key) &&
        (systemKeys.includes(key) ||
            key.startsWith('veh_base_') ||
            key.startsWith('veh_extra_') ||
            key.startsWith('veh_driver_'));

    const existingByKey = new Map();
    const customItems = [];

    (formState.details || []).forEach((item) => {
        if (isSystemKey(item.row_key)) {
            existingByKey.set(item.row_key, item);
        } else if (item.description || Number(item.rate) > 0 || Number(item.amount) > 0) {
            customItems.push(item);
        }
    });

    const synced = [];
    const vehicleRows = Array.isArray(formState.vehicles) ? formState.vehicles : [];

    if (vehicleRows.length > 0) {
        const bt = bookingTypes.find((t) => String(t.id) === String(formState.booking_type_id));
        const btName = bt?.name || 'Trip';

        const defaultGstEnabled =
            formState.gst_enabled !== undefined && formState.gst_enabled !== null
                ? Boolean(formState.gst_enabled)
                : true;
        const defaultGstPercent = defaultGstEnabled ? Math.max(0, Number(formState.gst_percent ?? 5)) : 0;

        const resolveGst = (prevRow) => {
            if (resetGstToForm || !prevRow) {
                return {
                    has_gst: defaultGstEnabled && defaultGstPercent > 0,
                    gst_percent: defaultGstEnabled ? defaultGstPercent : 0,
                    last_gst_percent: defaultGstPercent > 0 ? defaultGstPercent : 5,
                };
            }
            return {
                has_gst: prevRow.has_gst,
                gst_percent: prevRow.gst_percent,
                last_gst_percent: prevRow.last_gst_percent ?? 5,
            };
        };

        vehicleRows.forEach((v, idx) => {
            const vQty = Math.max(1, Number(v.quantity || 1));
            const vFrom =
                v.use_same_schedule !== false
                    ? formState.from_date_time
                    : (v.from_date_time || formState.from_date_time);
            const vTo =
                v.use_same_schedule !== false
                    ? formState.to_date_time
                    : (v.to_date_time || formState.to_date_time);
            const vDays = calculateTripDays(vFrom, vTo);
            const vNights = calculateTripNights(vFrom, vTo);

            const vBasePrice = Number(v.base_price ?? bt?.base_price ?? 0);
            const vMinKm = Number(v.min_km_per_day ?? bt?.min_km_per_day ?? 0);
            const vRatePerKm = Number(v.rate_per_km ?? bt?.rate_per_km ?? 0);
            const vNightCharge = Number(v.night_charge ?? bt?.night_charge ?? 0);
            const vPackageKm = vMinKm * vDays;
            const vLabel =
                v.vehicle_label && v.vehicle_type && !v.vehicle_label.toLowerCase().includes(v.vehicle_type.toLowerCase())
                    ? `${v.vehicle_label} (${v.vehicle_type})`
                    : (v.vehicle_label || v.vehicle_type || `Vehicle #${idx + 1}`);
            const qtyPrefix = vQty > 1 ? `${vQty}× ` : '';

            const baseKey = `veh_base_${idx}`;
            const prevBase = existingByKey.get(baseKey);
            synced.push(
                computeQuoteItem(
                    {
                        ...(prevBase || {}),
                        row_key: baseKey,
                        description: `${qtyPrefix}${vLabel} - ${btName} (${vDays}D, Min ${vPackageKm} KM)`,
                        qty: vQty * vDays,
                        rate: vBasePrice,
                        discount: prevBase?.discount ?? 0,
                        ...resolveGst(prevBase),
                    },
                    { preserveRaw: true }
                )
            );

            const hasVehOdo =
                (v.start_km !== '' && v.start_km !== null && v.start_km !== undefined) ||
                (v.end_km !== '' && v.end_km !== null && v.end_km !== undefined);
            const hasTopOdo =
                (formState.start_km !== '' && formState.start_km !== null && formState.start_km !== undefined) ||
                (formState.end_km !== '' && formState.end_km !== null && formState.end_km !== undefined);
            const vDistance = !isBooking
                ? Math.max(0, Number(v.estimated_km !== '' && v.estimated_km !== null && v.estimated_km !== undefined ? v.estimated_km : (formState.estimated_km || 0)))
                : hasVehOdo
                  ? Math.max(0, Number(v.end_km || 0) - Number(v.start_km || 0))
                  : hasTopOdo
                    ? Math.max(0, Number(formState.end_km || 0) - Number(formState.start_km || 0))
                    : 0;
            const vExtraKm = Math.max(0, vDistance - vPackageKm);

            const extraKey = `veh_extra_${idx}`;
            const prevExtra = existingByKey.get(extraKey);
            if (isBooking && !hasVehOdo && !hasTopOdo && !forceDistanceSync && prevExtra && Number(prevExtra.qty) > 0) {
                synced.push(
                    computeQuoteItem(
                        {
                            ...prevExtra,
                            rate: vRatePerKm,
                            ...resolveGst(prevExtra),
                        },
                        { preserveRaw: true }
                    )
                );
            } else if (vExtraKm > 0) {
                synced.push(
                    computeQuoteItem(
                        {
                            ...(prevExtra || {}),
                            row_key: extraKey,
                            description: `${qtyPrefix}${vLabel} Extra Distance (${vExtraKm} KM/veh)`,
                            qty: vQty * vExtraKm,
                            rate: vRatePerKm,
                            discount: prevExtra?.discount ?? 0,
                            ...resolveGst(prevExtra),
                        },
                        { preserveRaw: true }
                    )
                );
            }

            const driverKey = `veh_driver_${idx}`;
            const prevDriver = existingByKey.get(driverKey);
            if (v.driver_allowance) {
                const hasManual =
                    v.night_allowance_amount !== null &&
                    v.night_allowance_amount !== undefined &&
                    v.night_allowance_amount !== '';
                if (hasManual) {
                    synced.push(
                        computeQuoteItem(
                            {
                                ...(prevDriver || {}),
                                row_key: driverKey,
                                description: `${qtyPrefix}${vLabel} Driver Night Allowance`,
                                qty: vQty,
                                rate: round2(Number(v.night_allowance_amount || 0)),
                                discount: prevDriver?.discount ?? 0,
                                has_gst: false,
                                gst_percent: 0,
                            },
                            { preserveRaw: true }
                        )
                    );
                } else if (vNights > 0) {
                    synced.push(
                        computeQuoteItem(
                            {
                                ...(prevDriver || {}),
                                row_key: driverKey,
                                description: `${qtyPrefix}${vLabel} Driver Night Allowance`,
                                qty: vQty * vNights,
                                rate: vNightCharge,
                                discount: prevDriver?.discount ?? 0,
                                has_gst: false,
                                gst_percent: 0,
                            },
                            { preserveRaw: true }
                        )
                    );
                }
            }
        });
    } else if (formState.booking_type_id) {
        const bt = bookingTypes.find((t) => String(t.id) === String(formState.booking_type_id));
        const btName = bt?.name || 'Trip';
        const days = calculateTripDays(formState.from_date_time, formState.to_date_time);
        const nights = calculateTripNights(formState.from_date_time, formState.to_date_time);

        const numOrFallback = (val, fallback) =>
            val === '' || val === null || val === undefined ? Number(fallback ?? 0) : Number(val);

        const basePrice = numOrFallback(formState.base_price, bt?.base_price);
        const minKmPerDay = numOrFallback(formState.min_km_per_day, bt?.min_km_per_day);
        const ratePerKm = numOrFallback(formState.rate_per_km, bt?.rate_per_km);
        const nightCharge = numOrFallback(formState.night_charge, bt?.night_charge);

        const packageKm = minKmPerDay * days;

        const hasOdometer =
            (formState.start_km !== '' && formState.start_km !== null && formState.start_km !== undefined) ||
            (formState.end_km !== '' && formState.end_km !== null && formState.end_km !== undefined);
        const distanceKm =
            formState.estimated_km !== undefined
                ? Math.max(0, Number(formState.estimated_km || 0))
                : hasOdometer
                  ? Math.max(0, Number(formState.end_km || 0) - Number(formState.start_km || 0))
                  : 0;
        const extraKm = Math.max(0, distanceKm - packageKm);

        const defaultGstEnabled =
            formState.gst_enabled !== undefined && formState.gst_enabled !== null
                ? Boolean(formState.gst_enabled)
                : true;
        const defaultGstPercent = defaultGstEnabled ? Math.max(0, Number(formState.gst_percent ?? 5)) : 0;

        const resolveGst = (prevRow) => {
            if (resetGstToForm || !prevRow) {
                return {
                    has_gst: defaultGstEnabled && defaultGstPercent > 0,
                    gst_percent: defaultGstEnabled ? defaultGstPercent : 0,
                    last_gst_percent: defaultGstPercent > 0 ? defaultGstPercent : 5,
                };
            }
            return {
                has_gst: prevRow.has_gst,
                gst_percent: prevRow.gst_percent,
                last_gst_percent: prevRow.last_gst_percent ?? 5,
            };
        };

        const prevBase = existingByKey.get('base_package');
        synced.push(
            computeQuoteItem(
                {
                    ...(prevBase || {}),
                    row_key: 'base_package',
                    description: `${btName} Package (Min ${packageKm} KM)`,
                    qty: days,
                    rate: basePrice,
                    discount: prevBase?.discount ?? formState.base_discount ?? 0,
                    ...resolveGst(prevBase),
                },
                { preserveRaw: true }
            )
        );

        const prevExtra = existingByKey.get('extra_km');
        if (isBooking && !hasOdometer && !forceDistanceSync && prevExtra && Number(prevExtra.qty) > 0) {
            synced.push(
                computeQuoteItem(
                    {
                        ...prevExtra,
                        rate: ratePerKm,
                        ...resolveGst(prevExtra),
                    },
                    { preserveRaw: true }
                )
            );
        } else if (extraKm > 0) {
            synced.push(
                computeQuoteItem(
                    {
                        ...(prevExtra || {}),
                        row_key: 'extra_km',
                        description: `Extra Distance Charges (${extraKm} KM)`,
                        qty: extraKm,
                        rate: ratePerKm,
                        discount: prevExtra?.discount ?? formState.extra_km_discount ?? 0,
                        ...resolveGst(prevExtra),
                    },
                    { preserveRaw: true }
                )
            );
        }

        const prevDriver = existingByKey.get('driver_allowance');
        const hasManualFlatNight =
            isBooking &&
            formState.driver_allowance &&
            formState.night_allowance_amount !== null &&
            formState.night_allowance_amount !== undefined &&
            formState.night_allowance_amount !== '';

        if (hasManualFlatNight) {
            synced.push(
                computeQuoteItem(
                    {
                        ...(prevDriver || {}),
                        row_key: 'driver_allowance',
                        description: 'Driver Night Allowance',
                        qty: 1,
                        rate: round2(Number(formState.night_allowance_amount || 0)),
                        discount: prevDriver?.discount ?? 0,
                        has_gst: false,
                        gst_percent: 0,
                    },
                    { preserveRaw: true }
                )
            );
        } else {
            const targetNightQty = !preserveNightQty
                ? nights
                : prevDriver && Number(prevDriver.qty) > 0
                  ? prevDriver.qty
                  : nights > 0
                    ? nights
                    : 1;

            if (formState.driver_allowance && Number(targetNightQty) > 0) {
                synced.push(
                    computeQuoteItem(
                        {
                            ...(prevDriver || {}),
                            row_key: 'driver_allowance',
                            description: 'Driver Night Allowance',
                            qty: targetNightQty,
                            rate: nightCharge,
                            discount: prevDriver?.discount ?? 0,
                            has_gst: false,
                            gst_percent: 0,
                        },
                        { preserveRaw: true }
                    )
                );
            }
        }
    } else {
        (formState.details || []).forEach((item) => {
            if (!['toll_tax', 'border_tax'].includes(item.row_key)) {
                if (!customItems.includes(item) && (item.description || Number(item.rate) > 0 || Number(item.amount) > 0)) {
                    synced.push(item);
                }
            }
        });
    }

    if (!isBooking) {
        const estToll = Math.max(0, Number(formState.estimated_toll_tax || 0));
        if (estToll > 0) {
            const prevToll = existingByKey.get('toll_tax');
            synced.push(
                computeQuoteItem(
                    {
                        ...(prevToll || {}),
                        row_key: 'toll_tax',
                        description: 'Estimated Toll Tax',
                        qty: 1,
                        rate: estToll,
                        discount: prevToll?.discount ?? 0,
                        has_gst: false,
                        gst_percent: 0,
                    },
                    { preserveRaw: true }
                )
            );
        }

        const estBorder = Math.max(0, Number(formState.estimated_border_tax || 0));
        if (estBorder > 0) {
            const prevBorder = existingByKey.get('border_tax');
            synced.push(
                computeQuoteItem(
                    {
                        ...(prevBorder || {}),
                        row_key: 'border_tax',
                        description: 'Estimated Border Entry Tax',
                        qty: 1,
                        rate: estBorder,
                        discount: prevBorder?.discount ?? 0,
                        has_gst: false,
                        gst_percent: 0,
                    },
                    { preserveRaw: true }
                )
            );
        }
    }

    const result = [...synced, ...customItems];
    return result.length > 0 ? result : [createEmptyLineItem(Boolean(formState.gst_enabled ?? true), Number(formState.gst_percent ?? 5))];
}

/**
 * Compute booking bill breakdown supporting per-booking rate overrides, row discounts,
 * and total discount. GST applies only to net package and extra-KM charges, never to
 * toll tax, parking charges, driver allowance, or border entry taxes.
 */
export function calculateBookingBilling(booking) {
    if (!booking) return null;

    const bType = booking.booking_type || {};
    const ratePerKm = Number(booking.rate_per_km ?? bType.rate_per_km ?? 0);
    const minKmPerDay = Number(booking.min_km_per_day ?? bType.min_km_per_day ?? 0);
    const nightCharge = Number(booking.night_charge ?? bType.night_charge ?? 0);
    const basePrice = Number(booking.base_price ?? bType.base_price ?? 0);

    const days = calculateTripDays(booking.from_date_time, booking.to_date_time);
    const nights = calculateTripNights(booking.from_date_time, booking.to_date_time);

    const startKm = Number(booking.start_km || 0);
    const endKm = Number(booking.end_km || 0);
    const distance = Math.max(0, endKm - startKm);

    const grossBasePackageCost = round2(basePrice * days);
    const baseDiscount = round2(
        Math.min(Math.max(0, Number(booking.base_discount || 0)), grossBasePackageCost)
    );
    const basePackageCost = round2(Math.max(0, grossBasePackageCost - baseDiscount));

    const packageKm = minKmPerDay * days;
    const extraKm = Math.max(0, distance - packageKm);
    const grossExtraKmCost = round2(extraKm * ratePerKm);
    const extraKmDiscount = round2(
        Math.min(Math.max(0, Number(booking.extra_km_discount || 0)), grossExtraKmCost)
    );
    const extraKmCost = round2(Math.max(0, grossExtraKmCost - extraKmDiscount));

    // Non-GST charges: driver allowance, toll tax, parking, and border entry taxes
    const autoDriverAllow = booking.driver_allowance ? round2(nightCharge * nights) : 0;
    const rawManualNight = booking.night_allowance_amount;
    const isManualDriverAllow =
        Boolean(booking.driver_allowance) &&
        rawManualNight !== undefined &&
        rawManualNight !== null &&
        rawManualNight !== '';
    const driverAllow = isManualDriverAllow
        ? round2(Math.max(0, Number(rawManualNight || 0)))
        : autoDriverAllow;
    const toll = round2(Number(booking.toll_charge || 0));
    const parking = round2(
        (booking.parking_charges || []).reduce((sum, item) => sum + Number(item.amount || 0), 0)
    );
    const border = round2(
        (booking.border_taxes || []).reduce((sum, item) => sum + Number(item.amount || 0), 0)
    );

    const rawTaxableSubtotal = round2(basePackageCost + extraKmCost);
    const minBasePrice = round2(Math.max(0, Number(bType.base_price ?? basePrice ?? 0)));
    const minBaseAdjustment =
        minBasePrice > 0 && rawTaxableSubtotal < minBasePrice
            ? round2(minBasePrice - rawTaxableSubtotal)
            : 0;
    let minBaseApplied = minBaseAdjustment > 0;

    const taxableSubtotal = round2(Math.max(minBasePrice, rawTaxableSubtotal));
    const nonTaxableCharges = round2(driverAllow + toll + parking + border);
    const subtotal = round2(taxableSubtotal + nonTaxableCharges);
    const rowDiscountTotal = round2(baseDiscount + extraKmDiscount);

    const gstEnabled =
        booking.gst_enabled !== undefined && booking.gst_enabled !== null
            ? Boolean(booking.gst_enabled)
            : true;
    const gstPercent = gstEnabled ? Math.max(0, Number(booking.gst_percent ?? 5)) : 0;
    const totalGst = gstEnabled && gstPercent > 0 ? round2((taxableSubtotal * gstPercent) / 100) : 0;
    const cgst = round2(totalGst / 2);
    const sgst = round2(totalGst - cgst);

    const totalDiscount = round2(Math.max(0, Number(booking.discount_amount || 0)));
    const grandTotal = round2(Math.max(minBasePrice, subtotal + totalGst - totalDiscount));
    if (minBasePrice > 0 && subtotal + totalGst - totalDiscount < minBasePrice) {
        minBaseApplied = true;
    }

    const paid = round2(
        (booking.receipts || []).reduce((sum, r) => sum + Number(r.amount || 0), 0)
    );

    const parsedDetails = parseDetailsArray(booking.details);
    if (!booking._ignoreDetails && parsedDetails.length > 0) {
        const summary = summarizeQuotation(parsedDetails, 0, booking.discount_amount || 0, {
            bookingType: bType,
            bookingTypeId: booking.booking_type_id || bType.id || null,
            basePrice,
            gstEnabled:
                booking.gst_enabled !== undefined && booking.gst_enabled !== null
                    ? Boolean(booking.gst_enabled)
                    : true,
            gstPercent: booking.gst_percent ?? 5,
        });

        const items = summary.items;
        const baseRow = items.find((i) => i.row_key === 'base_package');
        const extraRow = items.find((i) => i.row_key === 'extra_km');
        const driverRow = items.find((i) => i.row_key === 'driver_allowance');

        const grossBasePackageCost = baseRow ? Number(baseRow.gross_amount || 0) : 0;
        const baseDiscount = baseRow
            ? Number(baseRow.effective_discount ?? baseRow.discount ?? 0)
            : round2(Math.max(0, Number(booking.base_discount || 0)));
        const basePackageCost = baseRow ? Number(baseRow.base_amount || 0) : 0;

        const grossExtraKmCost = extraRow ? Number(extraRow.gross_amount || 0) : 0;
        const extraKmDiscount = extraRow
            ? Number(extraRow.effective_discount ?? extraRow.discount ?? 0)
            : round2(Math.max(0, Number(booking.extra_km_discount || 0)));
        const extraKmCost = extraRow ? Number(extraRow.base_amount || 0) : 0;

        const autoDriverAllow = booking.driver_allowance ? round2(nightCharge * nights) : 0;
        const driverAllow = driverRow ? Number(driverRow.base_amount || 0) : 0;
        const isManualDriverAllow = Boolean(
            driverRow &&
                ((booking.night_allowance_amount !== undefined &&
                    booking.night_allowance_amount !== null &&
                    booking.night_allowance_amount !== '') ||
                    Math.abs(driverAllow - autoDriverAllow) > 0.01)
        );

        const toll = round2(
            items
                .filter((i) => i.row_key === 'toll_tax' || String(i.description || '').toLowerCase().includes('toll'))
                .reduce((sum, i) => sum + Number(i.base_amount || 0), 0)
        );
        const parking = round2(
            items
                .filter((i) => String(i.row_key || '').startsWith('parking') || String(i.description || '').toLowerCase().includes('parking'))
                .reduce((sum, i) => sum + Number(i.base_amount || 0), 0)
        );
        const border = round2(
            items
                .filter((i) => String(i.row_key || '').startsWith('border') || String(i.description || '').toLowerCase().includes('border'))
                .reduce((sum, i) => sum + Number(i.base_amount || 0), 0)
        );

        const taxableSubtotal = round2(summary.breakdown.reduce((sum, b) => sum + Number(b.taxableAmount || 0), 0));
        const nonTaxableCharges = round2(Math.max(0, summary.subtotal - taxableSubtotal));
        const subtotal = summary.subtotal;
        const totalGst = summary.gstTotal;
        const cgst = round2(totalGst / 2);
        const sgst = round2(totalGst - cgst);
        const gstPercent =
            summary.breakdown.length === 1 ? Number(summary.breakdown[0].rate) : Number(booking.gst_percent ?? 5);
        const gstEnabled = totalGst > 0 || Boolean(booking.gst_enabled);
        const grandTotal = summary.grandTotal;
        const balance = round2(grandTotal - paid);

        return {
            hasLineItems: true,
            items,
            breakdown: summary.breakdown,
            days,
            nights,
            distance,
            basePrice,
            minBasePrice: summary.minBasePrice,
            minBaseAdjustment: summary.minBaseAdjustment,
            minBaseApplied: summary.minBaseApplied,
            minKmPerDay,
            ratePerKm,
            nightCharge,
            grossBasePackageCost,
            baseDiscount,
            basePackageCost,
            packageKm,
            extraKm,
            grossExtraKmCost,
            extraKmDiscount,
            extraKmCost,
            rowDiscountTotal: summary.rowDiscountTotal,
            totalDiscount: summary.totalDiscount,
            autoDriverAllow,
            isManualDriverAllow,
            driverAllow,
            toll,
            parking,
            border,
            taxableSubtotal,
            nonTaxableCharges,
            subtotal,
            gstEnabled,
            gstPercent,
            totalGst,
            cgst,
            sgst,
            grandTotal,
            paid,
            balance,
        };
    }

    const balance = round2(grandTotal - paid);

    const legacyItems = [
        computeQuoteItem({
            row_key: 'base_package',
            description: `${bType?.name || 'Local'} Package (Min ${packageKm} KM)`,
            qty: days,
            rate: basePrice,
            discount: baseDiscount,
            has_gst: gstEnabled && gstPercent > 0,
            gst_percent: gstEnabled && gstPercent > 0 ? gstPercent : 0,
        }),
    ];
    if (extraKm > 0) {
        legacyItems.push(
            computeQuoteItem({
                row_key: 'extra_km',
                description: `Extra Distance Charges (${extraKm} KM)`,
                qty: extraKm,
                rate: ratePerKm,
                discount: extraKmDiscount,
                has_gst: gstEnabled && gstPercent > 0,
                gst_percent: gstEnabled && gstPercent > 0 ? gstPercent : 0,
            })
        );
    }
    if (driverAllow > 0) {
        legacyItems.push(
            computeQuoteItem({
                row_key: 'driver_allowance',
                description: 'Driver Night Allowance',
                qty: isManualDriverAllow ? 1 : nights,
                rate: isManualDriverAllow ? driverAllow : nightCharge,
                discount: 0,
                has_gst: false,
                gst_percent: 0,
            })
        );
    }
    if (toll > 0) {
        legacyItems.push(
            computeQuoteItem({
                row_key: 'toll_tax',
                description: 'Static Toll charges',
                qty: 1,
                rate: toll,
                discount: 0,
                has_gst: false,
                gst_percent: 0,
            })
        );
    }
    (booking.parking_charges || []).forEach((item) => {
        legacyItems.push(
            computeQuoteItem({
                description: `Parking Fee at ${item.location || 'Site'}`,
                qty: 1,
                rate: Number(item.amount || 0),
                discount: 0,
                has_gst: false,
                gst_percent: 0,
            })
        );
    });
    (booking.border_taxes || []).forEach((item) => {
        legacyItems.push(
            computeQuoteItem({
                description: `State entry border tax - ${item.state_name || 'Border'}`,
                qty: 1,
                rate: Number(item.amount || 0),
                discount: 0,
                has_gst: false,
                gst_percent: 0,
            })
        );
    });

    const legacyBreakdown =
        gstEnabled && gstPercent > 0 && taxableSubtotal > 0
            ? [{ rate: gstPercent, rateLabel: formatRateLabel(gstPercent), taxableAmount: taxableSubtotal, gstAmount: totalGst }]
            : [];

    return {
        hasLineItems: false,
        items: legacyItems,
        breakdown: legacyBreakdown,
        days,
        nights,
        distance,
        basePrice,
        minBasePrice,
        minBaseAdjustment,
        minBaseApplied,
        minKmPerDay,
        ratePerKm,
        nightCharge,
        grossBasePackageCost,
        baseDiscount,
        basePackageCost,
        packageKm,
        extraKm,
        grossExtraKmCost,
        extraKmDiscount,
        extraKmCost,
        rowDiscountTotal,
        totalDiscount,
        autoDriverAllow,
        isManualDriverAllow,
        driverAllow,
        toll,
        parking,
        border,
        taxableSubtotal,
        nonTaxableCharges,
        subtotal,
        gstEnabled,
        gstPercent,
        totalGst,
        cgst,
        sgst,
        grandTotal,
        paid,
        balance,
    };
}

/**
 * Resolve the firm details for a bill header, preferring Firm Setting when no
 * distinct override firm is attached to the booking.
 */
export function resolveBillFirm(booking, primaryFirm, firms = []) {
    if (booking?.firm_id) {
        if (primaryFirm && String(booking.firm_id) === String(primaryFirm.id)) {
            return primaryFirm;
        }
        if (booking.firm) {
            return booking.firm;
        }
        const matched = firms.find((f) => String(f.id) === String(booking.firm_id));
        if (matched) {
            return matched;
        }
    }

    return primaryFirm || firms[0] || {};
}

/**
 * Map a Quotation into initial Booking form fields, auto-populating booking type,
 * rates, departure/arrival datetimes, discounts, GST, and trip expenses.
 */
export function buildBookingPrefillFromQuotation(quote, bookingTypes = [], clients = []) {
    const lead = quote.lead || {};
    const clientPhone = lead.phone ? String(lead.phone).trim() : '';
    const clientName = lead.client_name ? String(lead.client_name).trim() : '';

    const matchedClient = clients.find(
        (c) =>
            (clientPhone && c.phone && String(c.phone).trim() === clientPhone) ||
            (clientName && c.name && c.name.toLowerCase() === clientName.toLowerCase())
    );

    const details = parseDetailsArray(quote.details);
    const baseRow = details.find((d) => d.row_key === 'base_package') || details[0];
    const extraKmRow = details.find((d) => d.row_key === 'extra_km');
    const driverRow =
        details.find((d) => d.row_key === 'driver_allowance') ||
        details.find((d) => String(d.description || '').toLowerCase().includes('driver'));

    const tollFromRows = round2(
        details
            .filter((d) => d.row_key === 'toll_tax' || String(d.description || '').toLowerCase().includes('toll'))
            .reduce((sum, d) => sum + Number(d.base_amount ?? d.amount ?? d.rate ?? 0), 0)
    );
    const estToll = round2(Number(quote.estimated_toll_tax || 0));
    const tollSum = tollFromRows > 0 ? tollFromRows : estToll;

    const parkingCharges = details
        .filter((d) => String(d.description || '').toLowerCase().includes('parking') && Number(d.base_amount ?? d.amount ?? d.rate ?? 0) > 0)
        .map((d) => ({ location: d.description, amount: round2(Number(d.base_amount ?? d.amount ?? d.rate ?? 0)) }));

    const borderFromRows = details
        .filter((d) => (d.row_key === 'border_tax' || String(d.description || '').toLowerCase().includes('border')) && Number(d.base_amount ?? d.amount ?? d.rate ?? 0) > 0)
        .map((d) => ({ state_name: d.description, amount: round2(Number(d.base_amount ?? d.amount ?? d.rate ?? 0)) }));
    const estBorder = round2(Number(quote.estimated_border_tax || 0));
    const borderTaxes =
        borderFromRows.length > 0
            ? borderFromRows
            : estBorder > 0
              ? [{ state_name: 'Estimated Border Entry Tax', amount: estBorder }]
              : [];

    const carriedDetails = details.map((item) => {
        const clean = { ...item };
        if (clean.row_key === 'toll_tax' || clean.row_key === 'border_tax') {
            delete clean.row_key;
        }
        return computeQuoteItem(clean, { preserveRaw: true });
    });
    if (!carriedDetails.some((d) => String(d.description || '').toLowerCase().includes('toll')) && estToll > 0) {
        carriedDetails.push(
            computeQuoteItem(
                { description: 'Toll Tax', qty: 1, rate: estToll, discount: 0, has_gst: false, gst_percent: 0 },
                { preserveRaw: true }
            )
        );
    }
    if (!carriedDetails.some((d) => String(d.description || '').toLowerCase().includes('border')) && estBorder > 0) {
        carriedDetails.push(
            computeQuoteItem(
                { description: 'Border Entry Tax', qty: 1, rate: estBorder, discount: 0, has_gst: false, gst_percent: 0 },
                { preserveRaw: true }
            )
        );
    }

    const bookingTypeId = quote.booking_type_id || bookingTypes[0]?.id || '';
    const matchedType =
        quote.booking_type || bookingTypes.find((t) => String(t.id) === String(bookingTypeId)) || {};

    const firstTaxableRow = details.find((d) => d.has_gst && Number(d.gst_percent) > 0);
    const gstEnabled =
        quote.gst_enabled !== undefined && quote.gst_enabled !== null
            ? Boolean(quote.gst_enabled)
            : Boolean(firstTaxableRow || details.length === 0);
    const gstPercent =
        quote.gst_percent !== undefined && quote.gst_percent !== null
            ? Number(quote.gst_percent)
            : Number(firstTaxableRow?.gst_percent ?? 5);

    const quoteDateStr = quote.date ? String(quote.date).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const fromDateTime = quote.from_date_time
        ? String(quote.from_date_time).replace(' ', 'T').slice(0, 16)
        : `${quoteDateStr}T09:00`;
    const toDateTime = quote.to_date_time
        ? String(quote.to_date_time).replace(' ', 'T').slice(0, 16)
        : new Date(new Date(fromDateTime).getTime() + 24 * 3600 * 1000).toISOString().slice(0, 16);

    const detailsSummary = details
        .filter((d) => d.description)
        .map(
            (d) =>
                `${d.description}${d.qty > 1 ? ` (x${d.qty})` : ''}${d.amount ? ` @ ₹${d.amount}` : ''}`
        )
        .join(', ');

    const remarksParts = [
        `Quotation #${quote.quotation_number}`,
        quote.estimated_work ? `Work: ${quote.estimated_work}` : null,
        quote.total_amount ? `Total: ₹${Number(quote.total_amount).toLocaleString('en-IN')}` : null,
        detailsSummary ? `Items: ${detailsSummary}` : null,
        lead.requirements ? `Lead req: ${lead.requirements}` : null,
    ]
        .filter(Boolean)
        .join(' | ');

    const prefillNights = calculateTripNights(fromDateTime, toDateTime);
    const resolvedNightRate = Number(quote.night_charge ?? driverRow?.rate ?? matchedType.night_charge ?? 0);
    const resolvedDriverAllowance =
        quote.driver_allowance !== undefined && quote.driver_allowance !== null
            ? Boolean(quote.driver_allowance || driverRow)
            : Boolean(driverRow || prefillNights > 0);
    const driverRowAmount = driverRow ? round2(Number(driverRow.base_amount ?? driverRow.amount ?? 0)) : null;
    const autoPrefillDriverAllow = round2(prefillNights * resolvedNightRate);
    const manualNightAmount =
        resolvedDriverAllowance && driverRow && driverRowAmount !== autoPrefillDriverAllow
            ? driverRowAmount
            : null;

    return {
        id: '',
        booking_type_id: bookingTypeId,
        base_price: quote.base_price ?? baseRow?.rate ?? matchedType.base_price ?? '',
        min_km_per_day: quote.min_km_per_day ?? matchedType.min_km_per_day ?? '',
        rate_per_km: quote.rate_per_km ?? extraKmRow?.rate ?? matchedType.rate_per_km ?? '',
        night_charge: quote.night_charge ?? driverRow?.rate ?? matchedType.night_charge ?? '',
        night_allowance_amount: manualNightAmount,
        firm_id: '',
        client_id: matchedClient ? matchedClient.id : '',
        create_new_client: !matchedClient,
        new_client_name: matchedClient ? '' : lead.client_name || '',
        new_client_phone: matchedClient ? '' : lead.phone || '',
        new_client_email: matchedClient ? '' : lead.email || '',
        from_place: quote.from_place || '',
        to_place: quote.to_place || '',
        from_date_time: fromDateTime,
        to_date_time: toDateTime,
        toll_charge: tollSum,
        parking_charges: parkingCharges,
        border_taxes: borderTaxes,
        driver_allowance: resolvedDriverAllowance,
        base_discount: Number(baseRow?.discount || 0),
        extra_km_discount: Number(extraKmRow?.discount || 0),
        discount_amount: Number(quote.discount_amount || 0),
        gst_enabled: gstEnabled,
        gst_percent: gstPercent,
        vehicles: normalizeVehicleRowsForForm(quote.vehicles, fromDateTime, toDateTime),
        details: carriedDetails,
        remarks: remarksParts,
    };
}

/**
 * Hydrate row-and-column booking details for the Booking form editor.
 */
export function hydrateBookingDetails(booking, bookingTypes = []) {
    const existing = parseDetailsArray(booking?.details);
    if (existing.length > 0) {
        return existing.map((item) => computeQuoteItem(item, { preserveRaw: true }));
    }
    const bType =
        booking?.booking_type ||
        bookingTypes.find((t) => String(t.id) === String(booking?.booking_type_id)) ||
        {};
    const bill = calculateBookingBilling({ ...booking, booking_type: bType, _ignoreDetails: true });
    if (bill?.items?.length > 0) {
        return bill.items.map((item) => computeQuoteItem(item, { preserveRaw: true }));
    }
    return [createEmptyLineItem(Boolean(booking?.gst_enabled ?? true), Number(booking?.gst_percent ?? 5))];
}
