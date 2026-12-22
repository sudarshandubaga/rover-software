import React from 'react';
import { Car, Plus, Trash2 } from 'lucide-react';
import { calculateTripDays, calculateTripNights, resolveVehicleRatesForBookingType } from '../utils/billing';

export default function FleetVehiclesSelector({
    vehicles = [],
    bookingType = null,
    vehicleTypes: masterVehicleTypes = [],
    fleetOptions = [],
    drivers = [],
    isBooking = false,
    tripFromDateTime = '',
    tripToDateTime = '',
    onAddVehicle,
    onUpdateVehicle,
    onRemoveVehicle,
}) {
    const typeRates = Array.isArray(bookingType?.vehicle_type_rates) ? bookingType.vehicle_type_rates : [];
    const vehicleTypes = Array.from(
        new Set([
            ...masterVehicleTypes.map((vt) => String(typeof vt === 'string' ? vt : vt?.name || '').trim()).filter(Boolean),
            ...typeRates.map((r) => String(r.vehicle_type || '').trim()).filter(Boolean),
            ...fleetOptions.map((v) => String(v.type || '').trim()).filter(Boolean),
            ...vehicles.map((v) => String(v.vehicle_type || '').trim()).filter(Boolean),
        ])
    );

    return (
        <div className="bg-white rounded-xl p-3.5 border border-indigo-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h5 className="text-xs font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                        <Car size={14} className="text-indigo-600" />
                        Vehicle Type &amp; Quantity (Multiple Allowed)
                    </h5>
                    <p className="text-[11px] text-slate-400">
                        Select vehicle types and quantities (e.g. 2 SUV + 1 Bus). Rates auto-load from Booking Type rate list.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onAddVehicle}
                    className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1 shadow-xs"
                >
                    <Plus size={14} /> Add Vehicle Type
                </button>
            </div>

            {vehicles.length === 0 ? (
                <div className="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-3 text-center">
                    No vehicle types added — using Booking Type default rates. Click <strong>+ Add Vehicle Type</strong> to add multiple vehicles.
                </div>
            ) : (
                <div className="space-y-2.5">
                    {vehicles.map((v, idx) => {
                        const effFrom = v.use_same_schedule !== false ? tripFromDateTime : (v.from_date_time || tripFromDateTime);
                        const effTo = v.use_same_schedule !== false ? tripToDateTime : (v.to_date_time || tripToDateTime);
                        const vDays = calculateTripDays(effFrom, effTo);
                        const vNights = calculateTripNights(effFrom, effTo);
                        const matchingFleet = fleetOptions.filter(
                            (opt) => !v.vehicle_type || String(opt.type || '').toLowerCase() === String(v.vehicle_type).toLowerCase()
                        );

                        return (
                            <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                                <div className="grid grid-cols-12 gap-2 items-end">
                                    <div className="col-span-6 sm:col-span-4">
                                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                                            Vehicle Type #{idx + 1}
                                        </label>
                                        <select
                                            value={v.vehicle_type || ''}
                                            onChange={(e) => onUpdateVehicle(idx, 'vehicle_type', e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs outline-none focus:border-indigo-500 font-semibold"
                                        >
                                            <option value="">-- Select Type --</option>
                                            {vehicleTypes.map((vt) => {
                                                const r = bookingType ? resolveVehicleRatesForBookingType(bookingType, vt) : null;
                                                return (
                                                    <option key={vt} value={vt}>
                                                        {vt}{r ? ` (₹${r.base_price}/d • ₹${r.rate_per_km}/km)` : ''}
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    </div>

                                    <div className="col-span-6 sm:col-span-2">
                                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                                            Model / Label
                                        </label>
                                        <input
                                            type="text"
                                            value={v.vehicle_label || ''}
                                            onChange={(e) => onUpdateVehicle(idx, 'vehicle_label', e.target.value)}
                                            placeholder="e.g. Creta"
                                            className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs outline-none focus:border-indigo-500"
                                        />
                                    </div>

                                    <div className="col-span-4 sm:col-span-1">
                                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Qty</label>
                                        <input
                                            type="number"
                                            min="1"
                                            value={v.quantity ?? 1}
                                            onChange={(e) => onUpdateVehicle(idx, 'quantity', e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-1.5 py-1.5 text-xs font-mono text-center outline-none focus:border-indigo-500"
                                        />
                                    </div>

                                    <div className="col-span-8 sm:col-span-4 flex flex-wrap items-center gap-2.5 pb-1">
                                        <label className="inline-flex items-center gap-1 text-xs text-slate-700 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={v.use_same_schedule !== false}
                                                onChange={(e) => onUpdateVehicle(idx, 'use_same_schedule', e.target.checked)}
                                                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                                            />
                                            Same Time
                                        </label>

                                        <label className="inline-flex items-center gap-1 text-xs text-slate-700 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(v.driver_allowance)}
                                                onChange={(e) => onUpdateVehicle(idx, 'driver_allowance', e.target.checked)}
                                                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                                            />
                                            Night ({vNights}N)
                                        </label>

                                        <span className="text-[10px] font-mono bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-200">
                                            {vDays}D/{vNights}N
                                        </span>
                                    </div>

                                    <div className="col-span-12 sm:col-span-1 text-right">
                                        <button
                                            type="button"
                                            onClick={() => onRemoveVehicle(idx)}
                                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50"
                                            title="Remove Vehicle Type"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>

                                {v.use_same_schedule === false && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200/70">
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-0.5">Vehicle Departure Date &amp; Time</label>
                                            <input
                                                type="datetime-local"
                                                value={v.from_date_time || ''}
                                                onChange={(e) => onUpdateVehicle(idx, 'from_date_time', e.target.value)}
                                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-0.5">Vehicle Arrival Date &amp; Time</label>
                                            <input
                                                type="datetime-local"
                                                value={v.to_date_time || ''}
                                                onChange={(e) => onUpdateVehicle(idx, 'to_date_time', e.target.value)}
                                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                                    <div>
                                        <label className="block text-[10px] text-slate-500 mb-0.5">Base/Day (₹)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={v.base_price ?? 0}
                                            onChange={(e) => onUpdateVehicle(idx, 'base_price', e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] text-slate-500 mb-0.5">Min KM/Day</label>
                                        <input
                                            type="number"
                                            min="0"
                                            value={v.min_km_per_day ?? 0}
                                            onChange={(e) => onUpdateVehicle(idx, 'min_km_per_day', e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] text-slate-500 mb-0.5">Rate/KM (₹)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={v.rate_per_km ?? 0}
                                            onChange={(e) => onUpdateVehicle(idx, 'rate_per_km', e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] text-slate-500 mb-0.5">Night/N (₹)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={v.night_charge ?? 0}
                                            onChange={(e) => onUpdateVehicle(idx, 'night_charge', e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    {!isBooking ? (
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-0.5">Est. KM/Veh</label>
                                            <input
                                                type="number"
                                                min="0"
                                                value={v.estimated_km ?? ''}
                                                onChange={(e) => onUpdateVehicle(idx, 'estimated_km', e.target.value)}
                                                placeholder="Trip KM"
                                                className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                    ) : (
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-0.5">Assign Fleet (Opt.)</label>
                                            <select
                                                value={v.vehicle_id || ''}
                                                onChange={(e) => onUpdateVehicle(idx, 'vehicle_id', e.target.value)}
                                                className="w-full bg-white border border-slate-200 rounded px-1.5 py-1 text-xs outline-none focus:border-indigo-500"
                                            >
                                                <option value="">-- Any {v.vehicle_type || 'Vehicle'} --</option>
                                                {matchingFleet.map((opt) => (
                                                    <option key={opt.id} value={opt.id}>
                                                        {opt.brand ? `${opt.brand} ` : ''}{opt.model} ({opt.vehicle_number})
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                </div>

                                {isBooking && (
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-0.5">Driver (Opt.)</label>
                                            <select
                                                value={v.driver_id || ''}
                                                onChange={(e) => onUpdateVehicle(idx, 'driver_id', e.target.value)}
                                                className="w-full bg-white border border-slate-200 rounded px-1.5 py-1 text-xs outline-none focus:border-indigo-500"
                                            >
                                                <option value="">-- Driver --</option>
                                                {drivers.map((d) => (
                                                    <option key={d.id} value={d.id}>{d.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-0.5">Start KM (Veh #{idx + 1})</label>
                                            <input
                                                type="number"
                                                value={v.start_km ?? ''}
                                                onChange={(e) => onUpdateVehicle(idx, 'start_km', e.target.value)}
                                                placeholder="Optional"
                                                className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-0.5">End KM (Veh #{idx + 1})</label>
                                            <input
                                                type="number"
                                                value={v.end_km ?? ''}
                                                onChange={(e) => onUpdateVehicle(idx, 'end_km', e.target.value)}
                                                placeholder="Optional"
                                                className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
