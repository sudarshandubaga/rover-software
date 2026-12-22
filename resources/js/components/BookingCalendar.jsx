import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
    Calendar as CalendarIcon,
    ChevronLeft,
    ChevronRight,
    Car,
    User,
    MapPin,
    Clock,
    X,
    Grid,
    List,
    AlertCircle,
    ArrowUpRight,
} from 'lucide-react';

function extractDateKey(dtStr) {
    if (!dtStr) return '';
    const match = String(dtStr).trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : '';
}

function toDateKey(year, monthIndex, day) {
    const mm = String(monthIndex + 1).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return `${year}-${mm}-${dd}`;
}

function formatDateTimeShort(dtStr) {
    if (!dtStr) return '—';
    const d = new Date(String(dtStr).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return String(dtStr);
    return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    });
}

const STATUS_BADGE_CLASSES = {
    Pending: 'bg-amber-50 text-amber-700 border-amber-200',
    Active: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Cancelled: 'bg-rose-50 text-rose-600 border-rose-200 line-through opacity-75',
};

const CHIP_CLASSES = {
    Pending: 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200',
    Active: 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200',
    Completed: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200',
    Cancelled: 'bg-rose-50 hover:bg-rose-100 text-rose-600 border-rose-200 line-through opacity-70',
};

export default function BookingCalendar({ onOpenBookingDesk = null }) {
    const now = new Date();
    const [currentMonth, setCurrentMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
    const [bookings, setBookings] = useState([]);
    const [fleetVehicles, setFleetVehicles] = useState([]);
    const [loading, setLoading] = useState(false);

    const [vehicleFilter, setVehicleFilter] = useState('All');
    const [statusFilter, setStatusFilter] = useState('ActiveOnly'); // All | ActiveOnly | Pending | Active | Completed | Cancelled
    const [viewMode, setViewMode] = useState('calendar'); // calendar | matrix
    const [selectedDayKey, setSelectedDayKey] = useState(null);

    useEffect(() => {
        fetchCalendarData();
    }, []);

    const fetchCalendarData = async () => {
        setLoading(true);
        try {
            const [bookingsRes, vehiclesRes] = await Promise.all([
                axios.get('/api/bookings'),
                axios.get('/api/vehicles'),
            ]);
            setBookings(bookingsRes.data || []);
            setFleetVehicles(vehiclesRes.data || []);
        } catch (err) {
            console.error('Error loading booking calendar data:', err);
        }
        setLoading(false);
    };

    const year = currentMonth.getFullYear();
    const monthIndex = currentMonth.getMonth();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const firstWeekday = new Date(year, monthIndex, 1).getDay(); // 0 = Sun
    const todayKey = toDateKey(now.getFullYear(), now.getMonth(), now.getDate());

    const monthLabel = currentMonth.toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
    });

    // Flatten each booking into per-vehicle schedule entries
    const vehicleEntries = useMemo(() => {
        const list = [];
        bookings.forEach((b) => {
            if (statusFilter === 'ActiveOnly' && b.status === 'Cancelled') return;
            if (statusFilter !== 'All' && statusFilter !== 'ActiveOnly' && b.status !== statusFilter) return;

            const rows = Array.isArray(b.vehicles) && b.vehicles.length > 0 ? b.vehicles : null;

            if (rows) {
                rows.forEach((v, idx) => {
                    const vId = v.vehicle_id ? String(v.vehicle_id) : '';
                    if (vehicleFilter !== 'All') {
                        if (vehicleFilter === 'UNASSIGNED') {
                            if (vId) return;
                        } else if (vId !== String(vehicleFilter)) {
                            return;
                        }
                    }

                    const fromDt = v.use_same_schedule === false && v.from_date_time ? v.from_date_time : b.from_date_time;
                    const toDt = v.use_same_schedule === false && v.to_date_time ? v.to_date_time : b.to_date_time;
                    const startKey = extractDateKey(fromDt);
                    const rawEndKey = extractDateKey(toDt);
                    const endKey = rawEndKey && rawEndKey >= startKey ? rawEndKey : startKey;
                    if (!startKey) return;

                    const vehObj = v.vehicle || null;
                    const vehNumber = vehObj?.vehicle_number || '';
                    const vehModel = vehObj
                        ? `${vehObj.brand ? vehObj.brand + ' ' : ''}${vehObj.model}`
                        : (v.vehicle_label || v.vehicle_type || 'Vehicle');
                    const vehType = v.vehicle_type || vehObj?.type || '';
                    const qty = Math.max(1, Number(v.quantity || 1));

                    list.push({
                        key: `${b.id}-v-${v.id || idx}`,
                        bookingId: b.id,
                        booking: b,
                        vehicleId: vId,
                        vehicleNumber: vehNumber,
                        vehicleLabel: vehModel,
                        vehicleType: vehType,
                        quantity: qty,
                        driverName: v.driver?.name || b.driver?.name || '',
                        clientName: b.client?.name || 'Client',
                        fromPlace: b.from_place,
                        toPlace: b.to_place,
                        fromDateTime: fromDt,
                        toDateTime: toDt,
                        startKey,
                        endKey,
                        status: b.status || 'Pending',
                    });
                });
            } else {
                const vId = b.vehicle_id ? String(b.vehicle_id) : '';
                if (vehicleFilter !== 'All') {
                    if (vehicleFilter === 'UNASSIGNED') {
                        if (vId) return;
                    } else if (vId !== String(vehicleFilter)) {
                        return;
                    }
                }

                const startKey = extractDateKey(b.from_date_time);
                const rawEndKey = extractDateKey(b.to_date_time);
                const endKey = rawEndKey && rawEndKey >= startKey ? rawEndKey : startKey;
                if (!startKey) return;

                const vehObj = b.vehicle || null;
                list.push({
                    key: `${b.id}-single`,
                    bookingId: b.id,
                    booking: b,
                    vehicleId: vId,
                    vehicleNumber: vehObj?.vehicle_number || '',
                    vehicleLabel: vehObj ? `${vehObj.brand ? vehObj.brand + ' ' : ''}${vehObj.model}` : 'Unassigned Vehicle',
                    vehicleType: vehObj?.type || '',
                    quantity: 1,
                    driverName: b.driver?.name || '',
                    clientName: b.client?.name || 'Client',
                    fromPlace: b.from_place,
                    toPlace: b.to_place,
                    fromDateTime: b.from_date_time,
                    toDateTime: b.to_date_time,
                    startKey,
                    endKey,
                    status: b.status || 'Pending',
                });
            }
        });
        return list;
    }, [bookings, vehicleFilter, statusFilter]);

    // Map dayKey -> entries active on that day
    const entriesByDay = useMemo(() => {
        const map = {};
        for (let d = 1; d <= daysInMonth; d++) {
            const dayKey = toDateKey(year, monthIndex, d);
            map[dayKey] = vehicleEntries.filter((e) => e.startKey <= dayKey && dayKey <= e.endKey);
        }
        return map;
    }, [vehicleEntries, year, monthIndex, daysInMonth]);

    const handlePrevMonth = () => setCurrentMonth(new Date(year, monthIndex - 1, 1));
    const handleNextMonth = () => setCurrentMonth(new Date(year, monthIndex + 1, 1));
    const handleToday = () => setCurrentMonth(new Date(now.getFullYear(), now.getMonth(), 1));

    const selectedEntries = selectedDayKey ? (entriesByDay[selectedDayKey] || []) : [];

    // Calendar grid cells (leading blanks + days)
    const calendarCells = [];
    for (let i = 0; i < firstWeekday; i++) {
        calendarCells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
        calendarCells.push(d);
    }

    // Matrix rows: all fleet vehicles (filtered if selected) + Unassigned row if any
    const matrixVehicles = useMemo(() => {
        if (vehicleFilter === 'UNASSIGNED') return [];
        if (vehicleFilter !== 'All') {
            return fleetVehicles.filter((v) => String(v.id) === String(vehicleFilter));
        }
        return fleetVehicles;
    }, [fleetVehicles, vehicleFilter]);

    const monthStartKey = toDateKey(year, monthIndex, 1);
    const monthEndKey = toDateKey(year, monthIndex, daysInMonth);
    const unassignedMonthEntries = useMemo(
        () => vehicleEntries.filter((e) => !e.vehicleId && e.startKey <= monthEndKey && e.endKey >= monthStartKey),
        [vehicleEntries, monthStartKey, monthEndKey]
    );

    return (
        <div className="space-y-5">
            {/* Header & Controls */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
                        <CalendarIcon className="text-indigo-600" size={24} />
                        Booking Calendar
                    </h2>
                    <p className="text-slate-500 text-sm">
                        See which vehicle &amp; vehicle number is booked on each date.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* View Switcher */}
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs">
                        <button
                            type="button"
                            onClick={() => setViewMode('calendar')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                                viewMode === 'calendar' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            <Grid size={14} /> Month Grid
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('matrix')}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                                viewMode === 'matrix' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            <List size={14} /> Vehicle Timeline
                        </button>
                    </div>

                    {/* Month Navigation */}
                    <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1 shadow-xs">
                        <button
                            type="button"
                            onClick={handlePrevMonth}
                            className="p-1.5 rounded hover:bg-slate-100 text-slate-600"
                            title="Previous Month"
                        >
                            <ChevronLeft size={16} />
                        </button>
                        <span className="px-2.5 text-sm font-bold text-slate-800 min-w-[135px] text-center">
                            {monthLabel}
                        </span>
                        <button
                            type="button"
                            onClick={handleNextMonth}
                            className="p-1.5 rounded hover:bg-slate-100 text-slate-600"
                            title="Next Month"
                        >
                            <ChevronRight size={16} />
                        </button>
                        <button
                            type="button"
                            onClick={handleToday}
                            className="ml-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                        >
                            Today
                        </button>
                    </div>
                </div>
            </div>

            {/* Filters & Legend */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                    <div>
                        <select
                            value={vehicleFilter}
                            onChange={(e) => setVehicleFilter(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500"
                        >
                            <option value="All">All Fleet Vehicles ({fleetVehicles.length})</option>
                            <option value="UNASSIGNED">Unassigned Vehicle Allocations Only</option>
                            {fleetVehicles.map((v) => (
                                <option key={v.id} value={v.id}>
                                    {v.vehicle_number} — {v.brand ? `${v.brand} ` : ''}{v.model} ({v.type})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500"
                        >
                            <option value="ActiveOnly">Active, Pending &amp; Completed</option>
                            <option value="All">All Statuses (Incl. Cancelled)</option>
                            <option value="Pending">Pending Only</option>
                            <option value="Active">Active (On-Road) Only</option>
                            <option value="Completed">Completed Only</option>
                            <option value="Cancelled">Cancelled Only</option>
                        </select>
                    </div>
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                    <span className="inline-flex items-center gap-1.5 text-amber-700">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span> Pending
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-indigo-700">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-500"></span> Active
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Completed
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-rose-600">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-400"></span> Cancelled
                    </span>
                </div>
            </div>

            {loading ? (
                <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-500 text-sm">
                    Loading booking calendar...
                </div>
            ) : viewMode === 'calendar' ? (
                /* MONTH GRID VIEW */
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-center">
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                            <div key={d} className="py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                {d}
                            </div>
                        ))}
                    </div>

                    <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                        {calendarCells.map((day, idx) => {
                            if (day === null) {
                                return <div key={`blank-${idx}`} className="min-h-[115px] bg-slate-50/40" />;
                            }
                            const dayKey = toDateKey(year, monthIndex, day);
                            const dayEntries = entriesByDay[dayKey] || [];
                            const isToday = dayKey === todayKey;
                            const visibleEntries = dayEntries.slice(0, 3);
                            const extraCount = dayEntries.length - visibleEntries.length;

                            return (
                                <div
                                    key={dayKey}
                                    onClick={() => setSelectedDayKey(dayKey)}
                                    className={`min-h-[115px] p-1.5 cursor-pointer transition-colors hover:bg-indigo-50/30 flex flex-col ${
                                        isToday ? 'bg-indigo-50/40 ring-1 ring-inset ring-indigo-300' : ''
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1 px-0.5">
                                        <span
                                            className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                                                isToday
                                                    ? 'bg-indigo-600 text-white'
                                                    : 'text-slate-700'
                                            }`}
                                        >
                                            {day}
                                        </span>
                                        {dayEntries.length > 0 && (
                                            <span className="text-[10px] font-bold text-slate-400">
                                                {dayEntries.length} {dayEntries.length === 1 ? 'veh' : 'vehs'}
                                            </span>
                                        )}
                                    </div>

                                    <div className="space-y-1 flex-1">
                                        {visibleEntries.map((entry) => {
                                            const chipStyle = CHIP_CLASSES[entry.status] || CHIP_CLASSES.Pending;
                                            const primaryLabel = entry.vehicleNumber
                                                ? entry.vehicleNumber
                                                : `${entry.quantity > 1 ? `${entry.quantity}× ` : ''}${entry.vehicleType || entry.vehicleLabel} (No Veh#)`;
                                            return (
                                                <div
                                                    key={entry.key}
                                                    title={`${primaryLabel} • ${entry.clientName} (${entry.fromPlace} → ${entry.toPlace})`}
                                                    className={`px-1.5 py-0.5 rounded border text-[10px] leading-tight truncate font-medium ${chipStyle}`}
                                                >
                                                    <span className="font-bold font-mono">{primaryLabel}</span>
                                                    <span className="opacity-80"> · {entry.clientName}</span>
                                                </div>
                                            );
                                        })}
                                        {extraCount > 0 && (
                                            <div className="text-[10px] font-bold text-indigo-600 px-1">
                                                +{extraCount} more...
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ) : (
                /* VEHICLE TIMELINE MATRIX VIEW */
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200">
                                    <th className="sticky left-0 z-10 bg-slate-50 p-2.5 text-left font-bold text-slate-600 border-r border-slate-200 min-w-[190px]">
                                        Vehicle (No. &amp; Type)
                                    </th>
                                    {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                                        const dk = toDateKey(year, monthIndex, d);
                                        const isToday = dk === todayKey;
                                        return (
                                            <th
                                                key={d}
                                                onClick={() => setSelectedDayKey(dk)}
                                                className={`p-1.5 text-center font-bold border-r border-slate-100 min-w-[30px] cursor-pointer hover:bg-indigo-50 ${
                                                    isToday ? 'bg-indigo-100 text-indigo-700' : 'text-slate-500'
                                                }`}
                                                title={`Click to view bookings on ${dk}`}
                                            >
                                                {d}
                                            </th>
                                        );
                                    })}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {matrixVehicles.map((fv) => (
                                    <tr key={fv.id} className="hover:bg-slate-50/60">
                                        <td className="sticky left-0 z-10 bg-white p-2.5 border-r border-slate-200">
                                            <div className="font-bold font-mono text-slate-800">{fv.vehicle_number}</div>
                                            <div className="text-[10px] text-slate-500 truncate max-w-[175px]">
                                                {fv.brand ? `${fv.brand} ` : ''}{fv.model} • {fv.type}
                                            </div>
                                        </td>
                                        {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                                            const dk = toDateKey(year, monthIndex, d);
                                            const matches = (entriesByDay[dk] || []).filter(
                                                (e) => String(e.vehicleId) === String(fv.id)
                                            );
                                            const first = matches[0];
                                            return (
                                                <td
                                                    key={dk}
                                                    onClick={() => setSelectedDayKey(dk)}
                                                    title={
                                                        first
                                                            ? `${fv.vehicle_number}: ${first.clientName} (${first.fromPlace} → ${first.toPlace}) [${first.status}]`
                                                            : `${fv.vehicle_number}: Available on ${dk}`
                                                    }
                                                    className="p-0.5 border-r border-slate-100 text-center cursor-pointer"
                                                >
                                                    {first ? (
                                                        <div
                                                            className={`h-6 rounded flex items-center justify-center text-[9px] font-bold border ${
                                                                CHIP_CLASSES[first.status] || CHIP_CLASSES.Pending
                                                            }`}
                                                        >
                                                            {matches.length > 1 ? matches.length : '●'}
                                                        </div>
                                                    ) : (
                                                        <div className="h-6 rounded hover:bg-slate-100" />
                                                    )}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}

                                {unassignedMonthEntries.length > 0 && (
                                    <tr className="bg-amber-50/20">
                                        <td className="sticky left-0 z-10 bg-amber-50/50 p-2.5 border-r border-slate-200">
                                            <div className="font-bold text-amber-800">Unassigned Vehicle#</div>
                                            <div className="text-[10px] text-amber-600">Pending fleet allocation</div>
                                        </td>
                                        {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                                            const dk = toDateKey(year, monthIndex, d);
                                            const matches = (entriesByDay[dk] || []).filter((e) => !e.vehicleId);
                                            return (
                                                <td
                                                    key={dk}
                                                    onClick={() => setSelectedDayKey(dk)}
                                                    className="p-0.5 border-r border-slate-100 text-center cursor-pointer"
                                                >
                                                    {matches.length > 0 ? (
                                                        <div className="h-6 rounded flex items-center justify-center text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                                            {matches.length}
                                                        </div>
                                                    ) : (
                                                        <div className="h-6 rounded" />
                                                    )}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                )}

                                {matrixVehicles.length === 0 && unassignedMonthEntries.length === 0 && (
                                    <tr>
                                        <td colSpan={daysInMonth + 1} className="p-8 text-center text-slate-400">
                                            No fleet vehicles found.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Day Detail Modal */}
            {selectedDayKey && (
                <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[85vh] shadow-xl border border-slate-100 flex flex-col overflow-hidden">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                            <div>
                                <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                                    <CalendarIcon size={18} className="text-indigo-600" />
                                    Vehicles Booked on{' '}
                                    {new Date(`${selectedDayKey}T00:00:00`).toLocaleDateString('en-IN', {
                                        weekday: 'short',
                                        day: 'numeric',
                                        month: 'long',
                                        year: 'numeric',
                                    })}
                                </h3>
                                <p className="text-xs text-slate-500">
                                    {selectedEntries.length} vehicle allocation(s) on this date
                                </p>
                            </div>
                            <button
                                onClick={() => setSelectedDayKey(null)}
                                className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-3">
                            {selectedEntries.length === 0 ? (
                                <div className="py-10 text-center text-slate-400 text-sm">
                                    <Car className="mx-auto mb-2 text-slate-300" size={28} />
                                    All vehicles are free on this date.
                                </div>
                            ) : (
                                selectedEntries.map((entry) => (
                                    <div
                                        key={entry.key}
                                        className="rounded-xl border border-slate-200 p-4 hover:border-indigo-200 transition-colors space-y-2.5"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="flex items-center gap-2.5">
                                                <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600">
                                                    <Car size={18} />
                                                </div>
                                                <div>
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        {entry.vehicleNumber ? (
                                                            <span className="font-mono font-bold text-sm text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                                                {entry.vehicleNumber}
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                                                <AlertCircle size={12} /> Vehicle# Not Assigned
                                                            </span>
                                                        )}
                                                        <span className="font-semibold text-sm text-slate-800">
                                                            {entry.quantity > 1 ? `${entry.quantity}× ` : ''}
                                                            {entry.vehicleLabel}
                                                        </span>
                                                        {entry.vehicleType && (
                                                            <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                                                                {entry.vehicleType}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-3">
                                                        <span className="inline-flex items-center gap-1">
                                                            <User size={12} /> Client: <strong className="text-slate-700">{entry.clientName}</strong>
                                                        </span>
                                                        {entry.driverName && (
                                                            <span>Driver: <strong className="text-slate-700">{entry.driverName}</strong></span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            <span
                                                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                                                    STATUS_BADGE_CLASSES[entry.status] || STATUS_BADGE_CLASSES.Pending
                                                }`}
                                            >
                                                {entry.status}
                                            </span>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                                            <div className="flex flex-wrap items-center gap-3">
                                                <span className="inline-flex items-center gap-1 font-medium">
                                                    <MapPin size={13} className="text-indigo-500" />
                                                    {entry.fromPlace} → {entry.toPlace}
                                                </span>
                                                <span className="inline-flex items-center gap-1 text-slate-500">
                                                    <Clock size={13} />
                                                    {formatDateTimeShort(entry.fromDateTime)} – {formatDateTimeShort(entry.toDateTime)}
                                                </span>
                                            </div>

                                            {onOpenBookingDesk && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedDayKey(null);
                                                        onOpenBookingDesk();
                                                    }}
                                                    className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-700 font-semibold"
                                                >
                                                    Booking Desk <ArrowUpRight size={13} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

