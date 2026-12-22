import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Plus, Edit2, Trash2, FileText, Search, X, User, Printer, Link2, ExternalLink, MessageSquare, Check, Loader2, Compass } from 'lucide-react';
import {
    calculateTripDays,
    calculateTripNights,
    computeQuoteItem,
    createEmptyLineItem,
    createVehicleRow,
    formatCurrency,
    formatRateLabel,
    normalizeVehicleRowsForForm,
    resolveVehicleRatesForBookingType,
    summarizeQuotation,
    syncBookingTypeQuoteItems,
    toLocalDateTimeInputValue,
} from '../utils/billing';
import FleetVehiclesSelector from './FleetVehiclesSelector';
import LineItemsEditor from './LineItemsEditor';

const createEmptyItem = (hasGst = true, gstPercent = 5, description = '') =>
    createEmptyLineItem(hasGst, gstPercent, description);

const createDefaultQuotationForm = (leadId = '', bookingTypes = [], vehicleTypes = []) => {
    const nowIso = toLocalDateTimeInputValue(new Date());
    const tomorrowIso = toLocalDateTimeInputValue(new Date(Date.now() + 24 * 3600 * 1000));
    const initialNights = calculateTripNights(nowIso, tomorrowIso);
    const defaultBt = bookingTypes[0] || null;
    const defaultVehicleType = defaultBt?.vehicle_type_rates?.[0]?.vehicle_type || vehicleTypes[0]?.name || '';
    const baseState = {
        id: '',
        lead_id: leadId,
        booking_type_id: defaultBt ? defaultBt.id : '',
        from_place: '',
        to_place: '',
        from_date_time: nowIso,
        to_date_time: tomorrowIso,
        estimated_work: '',
        estimated_km: '',
        estimated_toll_tax: '',
        estimated_border_tax: '',
        base_price: defaultBt ? Number(defaultBt.base_price) : '',
        min_km_per_day: defaultBt ? Number(defaultBt.min_km_per_day) : '',
        rate_per_km: defaultBt ? Number(defaultBt.rate_per_km) : '',
        night_charge: defaultBt ? Number(defaultBt.night_charge) : '',
        driver_allowance: initialNights > 0,
        quotation_number: 'QT-' + Date.now().toString().slice(-6),
        date: new Date().toISOString().split('T')[0],
        discount_amount: 0,
        gst_enabled: true,
        gst_percent: 5,
        total_amount: 0,
        vehicles: defaultBt
            ? [
                  createVehicleRow({
                      vehicleType: defaultVehicleType,
                      bookingType: defaultBt,
                      fromDateTime: nowIso,
                      toDateTime: tomorrowIso,
                      quantity: 1,
                      useSameSchedule: true,
                  }),
              ]
            : [],
        details: [createEmptyItem()],
        status: 'Draft',
    };

    if (defaultBt) {
        const synced = syncBookingTypeQuoteItems(baseState, bookingTypes, {
            resetGstToForm: true,
            preserveNightQty: false,
        });
        const summary = summarizeQuotation(synced, 0, 0, {
            bookingType: defaultBt,
            bookingTypeId: defaultBt.id,
            basePrice: defaultBt.base_price,
            gstEnabled: true,
            gstPercent: 5,
        });
        baseState.details = synced;
        baseState.total_amount = summary.grandTotal;
    }

    return baseState;
};

export default function QuotationCrud({ currentUser = null, prefillLead = null, onConsumePrefill = null, onSendToBooking = null }) {
    const [quotations, setQuotations] = useState([]);
    const [leads, setLeads] = useState([]);
    const [bookingTypes, setBookingTypes] = useState([]);
    const [fleetVehicles, setFleetVehicles] = useState([]);
    const [vehicleTypes, setVehicleTypes] = useState([]);
    const [firm, setFirm] = useState(null);
    const [search, setSearch] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [formData, setFormData] = useState(() => createDefaultQuotationForm());
    const [loading, setLoading] = useState(false);
    const [activePrint, setActivePrint] = useState(null);
    const [copiedId, setCopiedId] = useState(null);
    const [smsSendingId, setSmsSendingId] = useState(null);
    const [toastMsg, setToastMsg] = useState(null);

    useEffect(() => {
        fetchQuotations();
        fetchLeads();
        fetchBookingTypes();
        fetchFleetVehicles();
        fetchVehicleTypes();
        fetchFirm();

        const handleFirmUpdated = (event) => {
            if (event?.detail && event.detail.name) {
                setFirm(event.detail);
            } else {
                fetchFirm();
            }
        };
        window.addEventListener('firm-updated', handleFirmUpdated);
        return () => window.removeEventListener('firm-updated', handleFirmUpdated);
    }, []);

    // Open the quotation modal with the handed-off lead pre-selected
    useEffect(() => {
        if (prefillLead) {
            setFormData(createDefaultQuotationForm(prefillLead.id, bookingTypes));
            setModalOpen(true);
            if (onConsumePrefill) onConsumePrefill();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [prefillLead]);

    // Backfill default Booking Type rates and auto night allowance if bookingTypes load after modal opens
    useEffect(() => {
        if (!modalOpen || formData.id || bookingTypes.length === 0 || formData.booking_type_id) {
            return;
        }
        const firstBt = bookingTypes[0];
        const nights = calculateTripNights(formData.from_date_time, formData.to_date_time);
        const defaultVehicleType = firstBt.vehicle_type_rates?.[0]?.vehicle_type || vehicleTypes[0]?.name || '';
        const defaultVehicles =
            formData.vehicles && formData.vehicles.length > 0
                ? formData.vehicles
                : [
                      createVehicleRow({
                          vehicleType: defaultVehicleType,
                          bookingType: firstBt,
                          fromDateTime: formData.from_date_time,
                          toDateTime: formData.to_date_time,
                          quantity: 1,
                          useSameSchedule: true,
                      }),
                  ];
        updateTripAndSync(
            {
                booking_type_id: firstBt.id,
                base_price: Number(firstBt.base_price),
                min_km_per_day: Number(firstBt.min_km_per_day),
                rate_per_km: Number(firstBt.rate_per_km),
                night_charge: Number(firstBt.night_charge),
                driver_allowance: nights > 0,
                vehicles: defaultVehicles,
            },
            { resetGstToForm: true, preserveNightQty: false }
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bookingTypes, modalOpen]);

    const getQuoteSummaryOptions = (source) => {
        const matchedBt =
            source.booking_type ||
            bookingTypes.find((t) => String(t.id) === String(source.booking_type_id)) ||
            null;
        return {
            bookingType: matchedBt,
            bookingTypeId: source.booking_type_id || matchedBt?.id || null,
            basePrice: source.base_price,
            gstEnabled: source.gst_enabled !== undefined && source.gst_enabled !== null ? Boolean(source.gst_enabled) : true,
            gstPercent: source.gst_percent ?? 5,
        };
    };

    const fetchQuotations = async () => {
        setLoading(true);
        try {
            const res = await axios.get('/api/quotations');
            setQuotations(res.data);
        } catch (err) {
            console.error(err);
        }
        setLoading(false);
    };

    const fetchLeads = async () => {
        try {
            const res = await axios.get('/api/leads');
            setLeads(res.data);
        } catch (err) {
            console.error(err);
        }
    };

    const fetchBookingTypes = async () => {
        try {
            const res = await axios.get('/api/booking-types');
            setBookingTypes(res.data);
        } catch (err) {
            console.error(err);
        }
    };

    const fetchFleetVehicles = async () => {
        try {
            const res = await axios.get('/api/vehicles');
            setFleetVehicles(res.data || []);
        } catch (err) {
            console.error(err);
        }
    };

    const fetchVehicleTypes = async () => {
        try {
            const res = await axios.get('/api/vehicle-types');
            setVehicleTypes(res.data || []);
        } catch (err) {
            console.error(err);
        }
    };

    const fetchFirm = async () => {
        try {
            const res = await axios.get('/api/settings/firm');
            setFirm(res.data && res.data.name ? res.data : null);
        } catch (err) {
            console.error(err);
        }
    };

    const handleOpenPrint = (quote) => {
        setActivePrint(quote);
        fetchFirm();
    };

    const handleOpenModal = (quote = null) => {
        if (quote) {
            const summary = summarizeQuotation(
                quote.details,
                quote.total_amount,
                quote.discount_amount || 0,
                getQuoteSummaryOptions(quote)
            );
            const hydratedDetails = summary.items.length > 0 ? summary.items : [createEmptyItem()];
            setFormData({
                ...quote,
                booking_type_id: quote.booking_type_id || '',
                from_place: quote.from_place || '',
                to_place: quote.to_place || '',
                from_date_time: quote.from_date_time ? String(quote.from_date_time).replace(' ', 'T').slice(0, 16) : '',
                to_date_time: quote.to_date_time ? String(quote.to_date_time).replace(' ', 'T').slice(0, 16) : '',
                vehicles: normalizeVehicleRowsForForm(
                    quote.vehicles,
                    quote.from_date_time ? String(quote.from_date_time).replace(' ', 'T').slice(0, 16) : '',
                    quote.to_date_time ? String(quote.to_date_time).replace(' ', 'T').slice(0, 16) : ''
                ),
                estimated_work: quote.estimated_work || '',
                estimated_km: quote.estimated_km ?? '',
                estimated_toll_tax:
                    quote.estimated_toll_tax > 0
                        ? quote.estimated_toll_tax
                        : (summary.items.find((i) => i.row_key === 'toll_tax')?.rate ?? ''),
                estimated_border_tax:
                    quote.estimated_border_tax > 0
                        ? quote.estimated_border_tax
                        : (summary.items.find((i) => i.row_key === 'border_tax')?.rate ?? ''),
                base_price: quote.base_price ?? quote.booking_type?.base_price ?? '',
                min_km_per_day: quote.min_km_per_day ?? quote.booking_type?.min_km_per_day ?? '',
                rate_per_km: quote.rate_per_km ?? quote.booking_type?.rate_per_km ?? '',
                night_charge: quote.night_charge ?? quote.booking_type?.night_charge ?? '',
                driver_allowance: Boolean(quote.driver_allowance),
                discount_amount: quote.discount_amount ?? 0,
                gst_enabled: quote.gst_enabled !== undefined && quote.gst_enabled !== null ? Boolean(quote.gst_enabled) : true,
                gst_percent: quote.gst_percent ?? 5,
                date: quote.date ? String(quote.date).slice(0, 10) : new Date().toISOString().split('T')[0],
                details: hydratedDetails,
                total_amount: summary.items.length > 0 ? summary.grandTotal : Number(quote.total_amount || 0),
            });
        } else {
            setFormData(createDefaultQuotationForm('', bookingTypes));
        }
        setModalOpen(true);
    };

    const handleCloseModal = () => {
        setModalOpen(false);
    };

    const updateTripAndSync = (updates, { resetGstToForm = false, preserveNightQty = true } = {}) => {
        setFormData((prev) => {
            const next = { ...prev, ...updates };
            const datesChanged =
                Object.prototype.hasOwnProperty.call(updates, 'from_date_time') ||
                Object.prototype.hasOwnProperty.call(updates, 'to_date_time');

            if (datesChanged && updates.driver_allowance === undefined) {
                next.driver_allowance = calculateTripNights(next.from_date_time, next.to_date_time) > 0;
            }
            if (datesChanged && Array.isArray(next.vehicles) && next.vehicles.length > 0 && updates.vehicles === undefined) {
                next.vehicles = next.vehicles.map((v) => {
                    if (v.use_same_schedule === false) return v;
                    return {
                        ...v,
                        from_date_time: next.from_date_time,
                        to_date_time: next.to_date_time,
                        driver_allowance: calculateTripNights(next.from_date_time, next.to_date_time) > 0,
                    };
                });
            }

            const syncedDetails = syncBookingTypeQuoteItems(next, bookingTypes, {
                resetGstToForm,
                preserveNightQty: datesChanged ? false : preserveNightQty,
            });
            const summary = summarizeQuotation(syncedDetails, 0, next.discount_amount, getQuoteSummaryOptions(next));
            return { ...next, details: syncedDetails, total_amount: summary.grandTotal };
        });
    };

    const handleBookingTypeChange = (btId) => {
        if (!btId) {
            setFormData((prev) => {
                const next = { ...prev, booking_type_id: '' };
                const summary = summarizeQuotation(next.details, next.total_amount, next.discount_amount, getQuoteSummaryOptions(next));
                return { ...next, total_amount: summary.grandTotal };
            });
            return;
        }
        const bt = bookingTypes.find((t) => String(t.id) === String(btId));
        const nights = calculateTripNights(formData.from_date_time, formData.to_date_time);
        const updatedVehicles = (formData.vehicles || []).map((v) => {
            const vr = resolveVehicleRatesForBookingType(bt, v.vehicle_type, v.vehicle_id);
            return {
                ...v,
                base_price: vr.base_price,
                min_km_per_day: vr.min_km_per_day,
                rate_per_km: vr.rate_per_km,
                night_charge: vr.night_charge,
            };
        });
        updateTripAndSync(
            {
                booking_type_id: btId,
                base_price: bt ? Number(bt.base_price) : '',
                min_km_per_day: bt ? Number(bt.min_km_per_day) : '',
                rate_per_km: bt ? Number(bt.rate_per_km) : '',
                night_charge: bt ? Number(bt.night_charge) : '',
                driver_allowance: formData.id ? formData.driver_allowance : nights > 0,
                vehicles: updatedVehicles,
            },
            { preserveNightQty: Boolean(formData.id) }
        );
    };

    const handleAddQuoteVehicle = () => {
        const bt = bookingTypes.find((t) => String(t.id) === String(formData.booking_type_id)) || null;
        const defaultType = bt?.vehicle_type_rates?.[0]?.vehicle_type || vehicleTypes[0]?.name || '';
        const newRow = createVehicleRow({
            vehicleType: defaultType,
            bookingType: bt,
            fromDateTime: formData.from_date_time,
            toDateTime: formData.to_date_time,
            quantity: 1,
            useSameSchedule: true,
        });
        updateTripAndSync({ vehicles: [...(formData.vehicles || []), newRow] });
    };

    const handleUpdateQuoteVehicle = (idx, field, value) => {
        const bt = bookingTypes.find((t) => String(t.id) === String(formData.booking_type_id)) || null;
        const nextVehicles = (formData.vehicles || []).map((v, i) => {
            if (i !== idx) return v;
            const updated = { ...v, [field]: value };
            if (field === 'vehicle_type') {
                const vr = resolveVehicleRatesForBookingType(bt, value, updated.vehicle_id);
                updated.base_price = vr.base_price;
                updated.min_km_per_day = vr.min_km_per_day;
                updated.rate_per_km = vr.rate_per_km;
                updated.night_charge = vr.night_charge;
            }
            if (field === 'vehicle_id') {
                const matchedVeh = fleetVehicles.find((fv) => String(fv.id) === String(value)) || null;
                if (matchedVeh && !updated.vehicle_type) {
                    updated.vehicle_type = matchedVeh.type;
                }
                if (matchedVeh && !updated.vehicle_label) {
                    updated.vehicle_label = `${matchedVeh.brand ? matchedVeh.brand + ' ' : ''}${matchedVeh.model}`;
                }
                const vr = resolveVehicleRatesForBookingType(bt, updated.vehicle_type, value);
                updated.base_price = vr.base_price;
                updated.min_km_per_day = vr.min_km_per_day;
                updated.rate_per_km = vr.rate_per_km;
                updated.night_charge = vr.night_charge;
            }
            if (field === 'use_same_schedule' && Boolean(value)) {
                updated.from_date_time = formData.from_date_time;
                updated.to_date_time = formData.to_date_time;
                updated.driver_allowance = calculateTripNights(formData.from_date_time, formData.to_date_time) > 0;
            }
            if (field === 'from_date_time' || field === 'to_date_time') {
                updated.driver_allowance = calculateTripNights(updated.from_date_time, updated.to_date_time) > 0;
            }
            return updated;
        });
        updateTripAndSync({ vehicles: nextVehicles }, { preserveNightQty: false });
    };

    const handleRemoveQuoteVehicle = (idx) => {
        const nextVehicles = (formData.vehicles || []).filter((_, i) => i !== idx);
        updateTripAndSync({ vehicles: nextVehicles }, { preserveNightQty: false });
    };

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleAddQuoteItem = (preset = null) => {
        setFormData(prev => {
            const item = preset
                ? createEmptyItem(Boolean(preset.has_gst), preset.gst_percent ?? 0, preset.description)
                : createEmptyItem(Boolean(prev.gst_enabled), Number(prev.gst_percent ?? 5));
            const details = [...prev.details, item];
            return { ...prev, details };
        });
    };

    const handleRemoveQuoteItem = (index) => {
        setFormData(prev => {
            const removed = prev.details[index];
            const filtered = prev.details.filter((_, i) => i !== index);
            const details = filtered.length > 0 ? filtered : [createEmptyLineItem()];
            const next = { ...prev, details };
            if (removed?.row_key === 'toll_tax') next.estimated_toll_tax = '';
            if (removed?.row_key === 'border_tax') next.estimated_border_tax = '';
            if (removed?.row_key === 'driver_allowance') next.driver_allowance = false;
            const summary = summarizeQuotation(details, 0, next.discount_amount, getQuoteSummaryOptions(next));
            return { ...next, total_amount: summary.grandTotal };
        });
    };

    const handleQuoteItemChange = (index, field, value) => {
        setFormData(prev => {
            let rateOverride = {};
            const details = prev.details.map((item, i) => {
                if (i !== index) return item;
                if (field === 'has_gst') {
                    const checked = Boolean(value);
                    const restoredRate = Number(item.last_gst_percent) > 0 ? Number(item.last_gst_percent) : 5;
                    return computeQuoteItem(
                        {
                            ...item,
                            has_gst: checked,
                            gst_percent: checked ? restoredRate : 0,
                        },
                        { preserveRaw: true }
                    );
                }
                if (field === 'rate') {
                    if (item.row_key === 'base_package') rateOverride = { base_price: value };
                    if (item.row_key === 'extra_km') rateOverride = { rate_per_km: value };
                    if (item.row_key === 'driver_allowance') rateOverride = { night_charge: value };
                    if (item.row_key === 'toll_tax') rateOverride = { estimated_toll_tax: value };
                    if (item.row_key === 'border_tax') rateOverride = { estimated_border_tax: value };
                }
                return computeQuoteItem({ ...item, [field]: value }, { preserveRaw: true });
            });
            const next = { ...prev, ...rateOverride, details };
            const summary = summarizeQuotation(details, 0, next.discount_amount, getQuoteSummaryOptions(next));
            return { ...next, total_amount: summary.grandTotal };
        });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const summary = summarizeQuotation(formData.details, formData.total_amount, formData.discount_amount, getQuoteSummaryOptions(formData));
        const payload = {
            ...formData,
            booking_type_id: formData.booking_type_id || null,
            from_place: formData.from_place || null,
            to_place: formData.to_place || null,
            from_date_time: formData.from_date_time || null,
            to_date_time: formData.to_date_time || null,
            estimated_work: formData.estimated_work || null,
            estimated_km: formData.estimated_km === '' ? null : Number(formData.estimated_km),
            estimated_toll_tax: formData.estimated_toll_tax === '' ? 0 : Number(formData.estimated_toll_tax),
            estimated_border_tax: formData.estimated_border_tax === '' ? 0 : Number(formData.estimated_border_tax),
            base_price: formData.base_price === '' ? null : Number(formData.base_price),
            min_km_per_day: formData.min_km_per_day === '' ? null : Number(formData.min_km_per_day),
            rate_per_km: formData.rate_per_km === '' ? null : Number(formData.rate_per_km),
            night_charge: formData.night_charge === '' ? null : Number(formData.night_charge),
            driver_allowance: Boolean(formData.driver_allowance),
            discount_amount: summary.totalDiscount,
            gst_enabled: Boolean(formData.gst_enabled),
            gst_percent: Number(formData.gst_percent || 0),
            vehicles: (formData.vehicles || []).map((v) => ({
                vehicle_id: v.vehicle_id || null,
                vehicle_type: v.vehicle_type || null,
                vehicle_label: v.vehicle_label || null,
                quantity: Math.max(1, Number(v.quantity || 1)),
                use_same_schedule: v.use_same_schedule !== false,
                from_date_time: v.use_same_schedule !== false ? (formData.from_date_time || null) : (v.from_date_time || null),
                to_date_time: v.use_same_schedule !== false ? (formData.to_date_time || null) : (v.to_date_time || null),
                base_price: Number(v.base_price || 0),
                min_km_per_day: Number(v.min_km_per_day || 0),
                rate_per_km: Number(v.rate_per_km || 0),
                night_charge: Number(v.night_charge || 0),
                estimated_km: v.estimated_km === '' ? null : Number(v.estimated_km),
                driver_allowance: Boolean(v.driver_allowance),
                night_allowance_amount: v.night_allowance_amount === '' || v.night_allowance_amount === null ? null : Number(v.night_allowance_amount),
            })),
            details: summary.items.map(
                ({ effective_gst_percent, effective_discount, last_gst_percent, ...cleanItem }) => cleanItem
            ),
            total_amount: summary.grandTotal,
        };

        try {
            if (formData.id) {
                await axios.put(`/api/quotations/${formData.id}`, payload);
            } else {
                await axios.post('/api/quotations', payload);
            }
            fetchQuotations();
            handleCloseModal();
        } catch (err) {
            alert('Error saving quotation. Make sure the quotation number is unique.');
        }
    };

    const handleDelete = async (id) => {
        if (window.confirm('Are you sure you want to delete this quotation?')) {
            try {
                await axios.delete(`/api/quotations/${id}`);
                fetchQuotations();
            } catch (err) {
                alert('Error deleting quotation.');
            }
        }
    };

    const handleStatusChange = async (quote, status) => {
        try {
            await axios.put(`/api/quotations/${quote.id}`, {
                ...quote,
                status
            });
            fetchQuotations();
        } catch (err) {
            alert('Error updating status.');
        }
    };

    const handleCopyLink = (quote) => {
        const url = quote.public_url || `${window.location.origin}/q/${quote.public_token}`;
        navigator.clipboard.writeText(url);
        setCopiedId(quote.id);
        setTimeout(() => setCopiedId(null), 2500);
    };

    const handleSendSms = async (quote) => {
        setSmsSendingId(quote.id);
        try {
            const res = await axios.post(`/api/quotations/${quote.id}/send-sms`);
            if (res.data?.success) {
                setToastMsg({ type: 'success', text: `SMS dispatched successfully to ${res.data.recipient}!` });
            } else {
                setToastMsg({ type: 'error', text: res.data?.error || 'Failed to dispatch SMS' });
            }
        } catch (err) {
            setToastMsg({ type: 'error', text: err.response?.data?.error || err.response?.data?.message || 'Error sending SMS' });
        } finally {
            setSmsSendingId(null);
            setTimeout(() => setToastMsg(null), 6000);
        }
    };

    const renderToast = (extraClass = '') => toastMsg && (
        <div className={`p-4 rounded-xl text-sm font-semibold flex items-center justify-between shadow-sm border ${extraClass} ${
            toastMsg.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
        }`}>
            <span>{toastMsg.text}</span>
            <button onClick={() => setToastMsg(null)} className="text-xs uppercase tracking-wider font-bold opacity-75 hover:opacity-100 ml-3 shrink-0">
                Dismiss
            </button>
        </div>
    );

    const filteredQuotations = quotations.filter(q =>
        q.quotation_number.toLowerCase().includes(search.toLowerCase()) ||
        (q.lead && q.lead.client_name.toLowerCase().includes(search.toLowerCase()))
    );

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-slate-800">Quotations</h2>
                    <p className="text-slate-500 text-sm">Manage all quotations and estimates sent to leads and clients.</p>
                </div>
                <button
                    onClick={() => handleOpenModal()}
                    className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition-all text-sm w-full sm:w-auto"
                >
                    <Plus size={18} /> Generate Quotation
                </button>
            </div>

            {renderToast()}

            {/* Filter and Search */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
                <Search className="text-slate-400" size={20} />
                <input
                    type="text"
                    placeholder="Search by quote number or client name..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="bg-transparent border-0 outline-none w-full text-slate-700 text-sm focus:ring-0"
                />
            </div>

            {/* Table */}
            {loading ? (
                <div className="text-center py-12 text-slate-500">Loading quotations...</div>
            ) : filteredQuotations.length === 0 ? (
                <div className="text-center py-12 bg-white rounded-xl border border-dashed border-slate-300 text-slate-500">
                    No quotations found.
                </div>
            ) : (
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200">
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500">Quotation No.</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500">Lead / Client</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500">Total Amount</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-center">Status</th>
                                    <th className="p-4 text-xs font-bold uppercase tracking-wider text-slate-500 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredQuotations.map((quote) => {
                                    const rowSummary = summarizeQuotation(quote.details, quote.total_amount, quote.discount_amount || 0, getQuoteSummaryOptions(quote));
                                    const nightItem = rowSummary.items.find(
                                        (item) =>
                                            item.row_key === 'driver_allowance' ||
                                            String(item.description || '').toLowerCase().includes('driver')
                                    );
                                    return (
                                    <tr key={quote.id} className="hover:bg-slate-50/50 transition-colors">
                                        <td className="p-4 text-sm font-mono font-medium text-indigo-600">
                                            <div>{quote.quotation_number}</div>
                                            {quote.booking_type?.name && (
                                                <div className="text-[11px] font-sans text-slate-400 font-normal">
                                                    {quote.booking_type.name}
                                                    {(quote.from_place || quote.to_place) ? ` • ${quote.from_place || '?'} → ${quote.to_place || '?'}` : ''}
                                                </div>
                                            )}
                                            {quote.vehicles && quote.vehicles.length > 0 && (
                                                <div className="text-[10px] font-sans text-indigo-600 font-medium mt-0.5">
                                                    {quote.vehicles.map((v) => `${v.quantity}× ${v.vehicle_label || v.vehicle_type || v.vehicle?.model || 'Vehicle'}`).join(', ')}
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-4 text-sm">
                                            <div className="flex items-center gap-2">
                                                <div className="bg-slate-100 p-1.5 rounded-md text-slate-500">
                                                    <User size={14} />
                                                </div>
                                                <span className="font-semibold text-slate-700">{quote.lead ? quote.lead.client_name : 'Unknown Lead'}</span>
                                            </div>
                                        </td>
                                        <td className="p-4 text-sm text-slate-600">
                                            {new Date(quote.date).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                                        </td>
                                        <td className="p-4 text-sm font-bold text-slate-800">
                                            <div>₹{Number(quote.total_amount).toLocaleString('en-IN')}</div>
                                            {nightItem && Number(nightItem.amount) > 0 && (
                                                <div className="text-[11px] font-normal text-indigo-600">
                                                    Night ({nightItem.qty}): ₹{formatCurrency(nightItem.amount)}
                                                </div>
                                            )}
                                            {rowSummary.gstTotal > 0 && (
                                                <div className="text-[11px] font-normal text-slate-400">
                                                    Incl. GST ₹{formatCurrency(rowSummary.gstTotal)}
                                                </div>
                                            )}
                                            {(rowSummary.rowDiscountTotal > 0 || rowSummary.totalDiscount > 0) && (
                                                <div className="text-[11px] font-normal text-rose-500">
                                                    Disc: ₹{formatCurrency(rowSummary.rowDiscountTotal + rowSummary.totalDiscount)}
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-4 text-center">
                                            <select
                                                value={quote.status}
                                                onChange={(e) => handleStatusChange(quote, e.target.value)}
                                                className={`text-[11px] font-bold uppercase rounded border px-2 py-1 outline-none ${quote.status === 'Accepted' ? 'bg-emerald-100 text-emerald-700 border-emerald-200' :
                                                    quote.status === 'Rejected' ? 'bg-rose-100 text-rose-700 border-rose-200' :
                                                        quote.status === 'Sent' ? 'bg-blue-100 text-blue-700 border-blue-200' :
                                                            'bg-slate-200 text-slate-700 border-slate-300'
                                                    }`}
                                            >
                                                <option value="Draft">Draft</option>
                                                <option value="Sent">Sent</option>
                                                <option value="Accepted">Accepted</option>
                                                <option value="Rejected">Rejected</option>
                                            </select>
                                        </td>
                                        <td className="p-4 text-right">
                                            <div className="flex items-center justify-end gap-1">
                                                {/* Copy Public Link */}
                                                <button
                                                    onClick={() => handleCopyLink(quote)}
                                                    className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                                                    title={copiedId === quote.id ? "Link Copied!" : "Copy Public URL to Clipboard"}
                                                >
                                                    {copiedId === quote.id ? <Check size={16} className="text-emerald-600" /> : <Link2 size={16} />}
                                                </button>

                                                {/* Open Public Page */}
                                                <a
                                                    href={quote.public_url || `/q/${quote.public_token}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                                    title="Open Public Customer View"
                                                >
                                                    <ExternalLink size={16} />
                                                </a>

                                                {/* Send SMS to Customer */}
                                                <button
                                                    onClick={() => handleSendSms(quote)}
                                                    disabled={smsSendingId === quote.id}
                                                    className="p-1.5 text-slate-400 hover:text-sky-600 hover:bg-sky-50 rounded-lg transition-colors disabled:opacity-50"
                                                    title="Send Quotation SMS with Link to Customer"
                                                >
                                                    {smsSendingId === quote.id ? (
                                                        <Loader2 size={16} className="animate-spin text-sky-600" />
                                                    ) : (
                                                        <MessageSquare size={16} />
                                                    )}
                                                </button>

                                                {/* Create Booking from Quotation */}
                                                <button
                                                    onClick={() => onSendToBooking && onSendToBooking(quote)}
                                                    className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                                                    title="Create Booking from Quotation"
                                                >
                                                    <Compass size={16} />
                                                </button>

                                                <button
                                                    onClick={() => handleOpenPrint(quote)}
                                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                                    title="Print"
                                                >
                                                    <Printer size={16} />
                                                </button>
                                                <button
                                                    onClick={() => handleOpenModal(quote)}
                                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                                    title="Edit"
                                                >
                                                    <Edit2 size={16} />
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(quote.id)}
                                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                                    title="Delete"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Print View Overlay */}
            {activePrint && (() => {
                const printSummary = summarizeQuotation(activePrint.details, activePrint.total_amount, activePrint.discount_amount || 0, getQuoteSummaryOptions(activePrint));
                return (
                <div className="fixed inset-0 z-[100] bg-white flex flex-col items-center py-10 overflow-y-auto print:py-0 print:bg-white">
                    <div className="w-full max-w-4xl px-4 flex flex-wrap justify-between items-center gap-3 mb-6 print:hidden">
                        <button
                            onClick={() => setActivePrint(null)}
                            className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2 rounded-lg flex items-center gap-2 font-medium text-sm"
                        >
                            <X size={18} /> Close
                        </button>

                        <div className="flex items-center gap-2 flex-wrap">
                            <button
                                onClick={() => {
                                    const quoteToConvert = activePrint;
                                    setActivePrint(null);
                                    if (onSendToBooking) onSendToBooking(quoteToConvert);
                                }}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg flex items-center gap-1.5 font-semibold text-xs shadow-sm transition-colors"
                                title="Create Booking from this Quotation"
                            >
                                <Compass size={15} /> Create Booking
                            </button>

                            <button
                                onClick={() => handleCopyLink(activePrint)}
                                className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3.5 py-2 rounded-lg flex items-center gap-1.5 font-semibold text-xs transition-colors"
                            >
                                {copiedId === activePrint.id ? <Check size={15} /> : <Link2 size={15} />}
                                {copiedId === activePrint.id ? 'Copied Public Link!' : 'Copy Public Link'}
                            </button>

                            <a
                                href={activePrint.public_url || `/q/${activePrint.public_token}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2 rounded-lg flex items-center gap-1.5 font-semibold text-xs transition-colors"
                            >
                                <ExternalLink size={15} /> Open Web Page
                            </a>

                            <button
                                onClick={() => handleSendSms(activePrint)}
                                disabled={smsSendingId === activePrint.id}
                                className="bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 px-3.5 py-2 rounded-lg flex items-center gap-1.5 font-semibold text-xs transition-colors disabled:opacity-50"
                            >
                                {smsSendingId === activePrint.id ? <Loader2 size={15} className="animate-spin text-sky-600" /> : <MessageSquare size={15} />}
                                Send SMS
                            </button>

                            <button
                                onClick={() => window.print()}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-lg flex items-center gap-1.5 font-semibold text-xs shadow-sm transition-colors"
                            >
                                <Printer size={15} /> Print Document
                            </button>
                        </div>
                    </div>

                    {toastMsg && (
                        <div className="w-full max-w-4xl px-4 mb-4 print:hidden">
                            {renderToast()}
                        </div>
                    )}

                    <div className="w-full max-w-3xl bg-white border border-slate-200 shadow-xl print:shadow-none print:border-none rounded-xl p-10 print:p-0 print:m-0">
                        {/* Header (Dynamic from Firm Setting) */}
                        <div className="flex justify-between items-start gap-6 border-b-2 border-slate-800 pb-6 mb-8">
                            <div>
                                <img
                                    src={firm?.logo || '/images/logo.webp'}
                                    alt={firm?.name || 'Rover Rajasthan'}
                                    className="h-16 object-contain mb-4"
                                />
                                <h1 className="text-4xl font-black text-indigo-900 tracking-tight">QUOTATION</h1>
                                <p className="text-slate-500 mt-1 font-medium">Quote #{activePrint.quotation_number}</p>
                            </div>
                            <div className="text-right max-w-xs">
                                <h2 className="text-2xl font-bold text-slate-800">{firm?.name || 'Rover Rajasthan'}</h2>
                                {firm?.address && (
                                    <p className="text-slate-500 mt-1 text-sm whitespace-pre-line">{firm.address}</p>
                                )}
                                {firm?.phone && (
                                    <p className="text-slate-600 text-sm mt-1">
                                        Phone: <span className="font-medium text-slate-800">{firm.phone}</span>
                                    </p>
                                )}
                                {firm?.email && (
                                    <p className="text-slate-600 text-sm">
                                        Email: <span className="font-medium text-slate-800">{firm.email}</span>
                                    </p>
                                )}
                                {firm?.gst_number && (
                                    <p className="text-slate-500 font-mono text-xs mt-1">GSTIN: {firm.gst_number}</p>
                                )}
                                {firm?.pan_number && (
                                    <p className="text-slate-500 font-mono text-xs">PAN: {firm.pan_number}</p>
                                )}
                            </div>
                        </div>

                        {/* Addresses */}
                        <div className="flex justify-between mb-6">
                            <div className="bg-slate-50 p-4 rounded-lg flex-1 mr-4 border border-slate-100">
                                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Prepared For:</h3>
                                <p className="font-bold text-lg text-slate-800">{activePrint.lead?.client_name}</p>
                                <p className="text-slate-600 mt-1">Phone: {activePrint.lead?.phone}</p>
                                {activePrint.lead?.email && <p className="text-slate-600">Email: {activePrint.lead?.email}</p>}
                            </div>
                            <div className="bg-slate-50 p-4 rounded-lg flex-1 ml-4 border border-slate-100 text-right">
                                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Quote Details:</h3>
                                <p className="text-slate-800"><span className="font-medium">Date:</span> {new Date(activePrint.date).toLocaleDateString('en-IN')}</p>
                                <p className="text-slate-800 mt-1"><span className="font-medium">Valid Until:</span> {new Date(new Date(activePrint.date).getTime() + 15 * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN')}</p>
                                <p className="text-slate-800 mt-1"><span className="font-medium">Status:</span> {activePrint.status}</p>
                            </div>
                        </div>

                        {/* Trip Schedule & Estimated Work */}
                        {(activePrint.booking_type || activePrint.from_place || activePrint.to_place || activePrint.from_date_time || activePrint.to_date_time || activePrint.estimated_work || activePrint.estimated_km) && (
                            <div className="bg-indigo-50/50 border border-indigo-100 rounded-lg p-4 mb-6 text-xs grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    {activePrint.booking_type && (
                                        <p className="text-slate-700"><span className="font-bold text-slate-500 uppercase text-[10px]">Duty Type:</span> {activePrint.booking_type.name}</p>
                                    )}
                                    {(activePrint.from_place || activePrint.to_place) && (
                                        <p className="text-slate-700 mt-1"><span className="font-bold text-slate-500 uppercase text-[10px]">Route:</span> {activePrint.from_place || 'TBD'} → {activePrint.to_place || 'TBD'}</p>
                                    )}
                                    {activePrint.estimated_work && (
                                        <p className="text-slate-700 mt-1"><span className="font-bold text-slate-500 uppercase text-[10px]">Estimated Work:</span> {activePrint.estimated_work}</p>
                                    )}
                                </div>
                                <div className="sm:text-right">
                                    {activePrint.from_date_time && (
                                        <p className="text-slate-700"><span className="font-bold text-slate-500 uppercase text-[10px]">Departure:</span> {new Date(activePrint.from_date_time).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                                    )}
                                    {activePrint.to_date_time && (
                                        <p className="text-slate-700 mt-1"><span className="font-bold text-slate-500 uppercase text-[10px]">Arrival:</span> {new Date(activePrint.to_date_time).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                                    )}
                                    {activePrint.estimated_km > 0 && (
                                        <p className="text-slate-700 mt-1"><span className="font-bold text-slate-500 uppercase text-[10px]">Estimated Distance:</span> {activePrint.estimated_km} KM ({calculateTripDays(activePrint.from_date_time, activePrint.to_date_time)} Day(s))</p>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Items Table */}
                        <table className="w-full text-left mb-8 border-collapse">
                            <thead>
                                <tr className="bg-slate-800 text-white">
                                    <th className="p-3 rounded-tl-lg font-medium text-sm">#</th>
                                    <th className="p-3 font-medium text-sm">Description</th>
                                    <th className="p-3 text-center font-medium text-sm">Qty</th>
                                    <th className="p-3 text-right font-medium text-sm">Rate (₹)</th>
                                    <th className="p-3 text-right font-medium text-sm">Disc. (₹)</th>
                                    <th className="p-3 text-center font-medium text-sm">GST (%)</th>
                                    <th className="p-3 rounded-tr-lg text-right font-medium text-sm">Amount (₹)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {printSummary.items.map((item, idx) => (
                                    <tr key={idx} className="border-b border-slate-200">
                                        <td className="p-3 py-4 text-xs font-mono text-slate-400">{idx + 1}</td>
                                        <td className="p-3 py-4 text-slate-800">{item.description}</td>
                                        <td className="p-3 py-4 text-center text-slate-600">{item.qty}</td>
                                        <td className="p-3 py-4 text-right text-slate-600">{formatCurrency(item.rate)}</td>
                                        <td className="p-3 py-4 text-right text-rose-600 font-medium">
                                            {item.effective_discount > 0 ? `-₹${formatCurrency(item.effective_discount)}` : '—'}
                                        </td>
                                        <td className="p-3 py-4 text-center text-slate-600">
                                            {item.has_gst && item.effective_gst_percent > 0 ? (
                                                <div>
                                                    <span className="font-semibold text-slate-700">{formatRateLabel(item.effective_gst_percent)}%</span>
                                                    <div className="text-[11px] text-slate-400">₹{formatCurrency(item.gst_amount)}</div>
                                                </div>
                                            ) : (
                                                <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-xs font-medium">
                                                    No GST
                                                </span>
                                            )}
                                        </td>
                                        <td className="p-3 py-4 text-right font-bold text-slate-800">{formatCurrency(item.amount)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {/* Totals */}
                        <div className="flex justify-end mb-12">
                            <div className="w-full sm:w-80">
                                {printSummary.rowDiscountTotal > 0 && (
                                    <div className="flex justify-between items-center py-2 border-b border-slate-200 text-sm text-rose-600">
                                        <span className="font-medium">Row Discounts</span>
                                        <span className="font-semibold">- ₹{formatCurrency(printSummary.rowDiscountTotal)}</span>
                                    </div>
                                )}
                                {printSummary.minBaseAdjustment > 0 && (
                                    <div className="flex justify-between items-center py-2 border-b border-slate-200 text-sm text-amber-700">
                                        <span className="font-medium">Min. Base Price Adjustment (Floor ₹{formatCurrency(printSummary.minBasePrice)})</span>
                                        <span className="font-semibold">+ ₹{formatCurrency(printSummary.minBaseAdjustment)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between items-center py-2 border-b border-slate-200 text-sm">
                                    <span className="text-slate-500 font-medium">Subtotal (Excl. GST)</span>
                                    <span className="text-slate-800 font-bold">₹{formatCurrency(printSummary.subtotal)}</span>
                                </div>
                                {printSummary.breakdown.length > 0 ? (
                                    printSummary.breakdown.map((grp) => (
                                        <div key={grp.rateLabel} className="flex justify-between items-center py-2 border-b border-slate-200 text-sm">
                                            <span className="text-slate-500 font-medium">
                                                GST ({grp.rateLabel}% on ₹{formatCurrency(grp.taxableAmount)})
                                            </span>
                                            <span className="text-slate-800 font-semibold">₹{formatCurrency(grp.gstAmount)}</span>
                                        </div>
                                    ))
                                ) : (
                                    <div className="flex justify-between items-center py-2 border-b border-slate-200 text-sm">
                                        <span className="text-slate-500 font-medium">Tax (GST)</span>
                                        <span className="text-slate-500 font-medium">₹0.00 (No GST)</span>
                                    </div>
                                )}
                                {printSummary.totalDiscount > 0 && (
                                    <div className="flex justify-between items-center py-2 border-b border-slate-200 text-sm text-rose-600">
                                        <span className="font-medium">Total Discount</span>
                                        <span className="font-semibold">- ₹{formatCurrency(printSummary.totalDiscount)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between items-center py-3 mt-2 bg-indigo-50 px-4 rounded-lg">
                                    <span className="text-indigo-900 font-bold text-lg">Total Amount</span>
                                    <span className="text-indigo-600 font-black text-xl">₹{formatCurrency(printSummary.grandTotal || activePrint.total_amount)}</span>
                                </div>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="border-t border-slate-200 pt-6 grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm text-slate-500">
                            <div>
                                <p className="font-bold text-slate-700 mb-1">Terms & Conditions:</p>
                                <ul className="list-disc pl-5 space-y-1 text-xs">
                                    <li>Quotation is valid for 15 days from the date of issue.</li>
                                    <li>Toll taxes, parking, and border taxes as per actuals unless included above.</li>
                                    <li>50% advance payment required for confirmation of booking.</li>
                                </ul>
                            </div>
                            {(firm?.bank_name || firm?.bank_account_no || firm?.bank_ifsc) && (
                                <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200 text-xs">
                                    <p className="font-bold text-slate-700 uppercase tracking-wider mb-1.5">Bank Details</p>
                                    {firm?.bank_name && <div>Bank: <strong className="text-slate-800">{firm.bank_name}</strong></div>}
                                    {firm?.bank_account_no && <div>A/C No: <strong className="font-mono text-slate-800">{firm.bank_account_no}</strong></div>}
                                    {firm?.bank_ifsc && <div>IFSC: <strong className="font-mono text-slate-800">{firm.bank_ifsc}</strong></div>}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                );
            })()}

            {/* Modal */}
            {modalOpen && (() => {
                const modalSummary = summarizeQuotation(formData.details, 0, formData.discount_amount, getQuoteSummaryOptions(formData));
                const tripDays = calculateTripDays(formData.from_date_time, formData.to_date_time);
                const tripNights = calculateTripNights(formData.from_date_time, formData.to_date_time);
                const packageMinKm = Number(formData.min_km_per_day || 0) * tripDays;
                const estExtraKm = Math.max(0, Number(formData.estimated_km || 0) - packageMinKm);
                return (
                <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-5xl shadow-xl border border-slate-100 flex flex-col overflow-hidden max-h-[92vh]">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-slate-800">
                                {formData.id ? 'Edit Quotation' : 'Create Quotation'}
                            </h3>
                            <button onClick={handleCloseModal} className="p-1 text-slate-400 hover:bg-slate-50 rounded-lg">
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Select Lead / Client *</label>
                                    <select
                                        name="lead_id"
                                        required
                                        value={formData.lead_id}
                                        onChange={handleInputChange}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-sm focus:bg-white focus:border-indigo-600 outline-none"
                                    >
                                        <option value="">-- Choose Lead --</option>
                                        {leads.map(lead => (
                                            <option key={lead.id} value={lead.id}>{lead.client_name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Quote Ref # *</label>
                                    <input
                                        type="text"
                                        name="quotation_number"
                                        required
                                        value={formData.quotation_number}
                                        onChange={handleInputChange}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-sm focus:bg-white focus:border-indigo-600 outline-none font-mono"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">Quote Date &amp; Status *</label>
                                    <div className="flex gap-1.5">
                                        <input
                                            type="date"
                                            name="date"
                                            required
                                            value={formData.date}
                                            onChange={handleInputChange}
                                            className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs focus:bg-white focus:border-indigo-600 outline-none"
                                        />
                                        <select
                                            name="status"
                                            value={formData.status}
                                            onChange={handleInputChange}
                                            className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-2 text-xs focus:bg-white focus:border-indigo-600 outline-none"
                                        >
                                            <option value="Draft">Draft</option>
                                            <option value="Sent">Sent</option>
                                            <option value="Accepted">Accepted</option>
                                            <option value="Rejected">Rejected</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* Trip, Booking Type & Estimated Work (Booking-style) */}
                            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/80 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                        Trip Schedule, Booking Type &amp; Estimated Work
                                    </h4>
                                    {formData.booking_type_id && (!formData.vehicles || formData.vehicles.length === 0) && (
                                        <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded border border-indigo-200">
                                            Duration: {tripDays} Day(s), {tripNights} Night(s) • Min: {packageMinKm} KM
                                            {estExtraKm > 0 ? ` • Extra: ${estExtraKm} KM` : ''}
                                        </span>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">Booking Type (Fetch Rates)</label>
                                        <select
                                            value={formData.booking_type_id}
                                            onChange={(e) => handleBookingTypeChange(e.target.value)}
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-500"
                                        >
                                            <option value="">-- Custom / Manual Line Items --</option>
                                            {bookingTypes.map((bt) => (
                                                <option key={bt.id} value={bt.id}>
                                                    {bt.name} (₹{bt.base_price}/day, Min {bt.min_km_per_day} KM, ₹{bt.rate_per_km}/KM)
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">From Location (Departure Place)</label>
                                        <input
                                            type="text"
                                            value={formData.from_place}
                                            onChange={(e) => setFormData({ ...formData, from_place: e.target.value })}
                                            placeholder="e.g. Jaipur Airport"
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">To Location (Arrival Place)</label>
                                        <input
                                            type="text"
                                            value={formData.to_place}
                                            onChange={(e) => setFormData({ ...formData, to_place: e.target.value })}
                                            placeholder="e.g. Udaipur City Palace"
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">Departure Date &amp; Time</label>
                                        <input
                                            type="datetime-local"
                                            value={formData.from_date_time}
                                            onChange={(e) => updateTripAndSync({ from_date_time: e.target.value })}
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">Arrival Date &amp; Time</label>
                                        <input
                                            type="datetime-local"
                                            value={formData.to_date_time}
                                            onChange={(e) => updateTripAndSync({ to_date_time: e.target.value })}
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">Estimated Distance (KM)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            value={formData.estimated_km}
                                            onChange={(e) => updateTripAndSync({ estimated_km: e.target.value })}
                                            placeholder="e.g. 550"
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-500 font-mono"
                                        />
                                    </div>
                                    {(!formData.vehicles || formData.vehicles.length === 0) && (
                                        <div>
                                            <label className="block text-[11px] text-slate-500 mb-1">
                                                Driver Allowance? <span className="text-indigo-600 font-semibold">({tripNights} Night(s))</span>
                                            </label>
                                            <div className="flex gap-4 items-center pt-1.5">
                                                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                                    <input
                                                        type="radio"
                                                        name="quote_driver_allowance"
                                                        checked={formData.driver_allowance === true}
                                                        onChange={() => updateTripAndSync({ driver_allowance: true })}
                                                        className="text-indigo-600 focus:ring-0"
                                                    /> Yes
                                                </label>
                                                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                                    <input
                                                        type="radio"
                                                        name="quote_driver_allowance"
                                                        checked={formData.driver_allowance === false}
                                                        onChange={() => updateTripAndSync({ driver_allowance: false })}
                                                        className="text-indigo-600 focus:ring-0"
                                                    /> No
                                                </label>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className="sm:col-span-2">
                                        <label className="block text-[11px] text-slate-500 mb-1">Estimated Work / Itinerary</label>
                                        <input
                                            type="text"
                                            value={formData.estimated_work}
                                            onChange={(e) => setFormData({ ...formData, estimated_work: e.target.value })}
                                            placeholder="e.g. 3 days sightseeing in Udaipur, Kumbhalgarh & return drop"
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">Default Trip GST (%)</label>
                                        <div className="flex items-center gap-2">
                                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(formData.gst_enabled)}
                                                    onChange={(e) => updateTripAndSync({ gst_enabled: e.target.checked }, { resetGstToForm: true })}
                                                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                                                />
                                                GST
                                            </label>
                                            {formData.gst_enabled && (
                                                <div className="relative flex-1">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="100"
                                                        step="0.01"
                                                        value={formData.gst_percent}
                                                        onChange={(e) => updateTripAndSync({ gst_percent: e.target.value }, { resetGstToForm: true })}
                                                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 pr-6 py-1.5 text-xs outline-none focus:border-indigo-500"
                                                    />
                                                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">%</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">Estimated Toll Tax (₹) <span className="text-[10px] text-slate-400">(No GST)</span></label>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={formData.estimated_toll_tax}
                                            onChange={(e) => updateTripAndSync({ estimated_toll_tax: e.target.value })}
                                            placeholder="e.g. 600"
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-mono outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] text-slate-500 mb-1">Estimated Border Entry Tax (₹) <span className="text-[10px] text-slate-400">(No GST)</span></label>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={formData.estimated_border_tax}
                                            onChange={(e) => updateTripAndSync({ estimated_border_tax: e.target.value })}
                                            placeholder="e.g. 1200"
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-mono outline-none focus:border-indigo-500"
                                        />
                                    </div>
                                </div>

                                {formData.booking_type_id && (!formData.vehicles || formData.vehicles.length === 0) && (
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200/70">
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Base Price / Day (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={formData.base_price}
                                                onChange={(e) => updateTripAndSync({ base_price: e.target.value })}
                                                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Min KM / Day</label>
                                            <input
                                                type="number"
                                                min="0"
                                                value={formData.min_km_per_day}
                                                onChange={(e) => updateTripAndSync({ min_km_per_day: e.target.value })}
                                                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Rate / KM (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={formData.rate_per_km}
                                                onChange={(e) => updateTripAndSync({ rate_per_km: e.target.value })}
                                                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Night Charge / Night (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={formData.night_charge}
                                                onChange={(e) => updateTripAndSync({ night_charge: e.target.value })}
                                                className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>

                            <FleetVehiclesSelector
                                vehicles={formData.vehicles || []}
                                fleetOptions={fleetVehicles}
                                vehicleTypes={vehicleTypes}
                                bookingType={bookingTypes.find((t) => String(t.id) === String(formData.booking_type_id)) || null}
                                isBooking={false}
                                tripFromDateTime={formData.from_date_time}
                                tripToDateTime={formData.to_date_time}
                                onAddVehicle={handleAddQuoteVehicle}
                                onUpdateVehicle={handleUpdateQuoteVehicle}
                                onRemoveVehicle={handleRemoveQuoteVehicle}
                            />

                            <LineItemsEditor
                                items={formData.details}
                                summary={modalSummary}
                                totalDiscount={formData.discount_amount}
                                onAddItem={handleAddQuoteItem}
                                onChangeItem={handleQuoteItemChange}
                                onRemoveItem={handleRemoveQuoteItem}
                                onTotalDiscountChange={(val) => {
                                    setFormData(prev => {
                                        const summary = summarizeQuotation(prev.details, 0, val, getQuoteSummaryOptions(prev));
                                        return { ...prev, discount_amount: val, total_amount: summary.grandTotal };
                                    });
                                }}
                            />

                            <div className="border-t border-slate-100 pt-4 flex items-center justify-between gap-3">
                                <div>
                                    {formData.id && onSendToBooking && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const currentLead = leads.find(l => String(l.id) === String(formData.lead_id));
                                                const currentBt = bookingTypes.find(bt => String(bt.id) === String(formData.booking_type_id));
                                                const quoteData = { ...formData, lead: currentLead, booking_type: currentBt };
                                                handleCloseModal();
                                                onSendToBooking(quoteData);
                                            }}
                                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg text-sm transition-colors flex items-center gap-1.5 shadow-sm"
                                            title="Convert this Quotation to a Booking directly"
                                        >
                                            <Compass size={16} /> Create Booking
                                        </button>
                                    )}
                                </div>
                                <div className="flex items-center gap-3">
                                    <button
                                        type="button"
                                        onClick={handleCloseModal}
                                        className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 text-sm transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg text-sm transition-colors"
                                    >
                                        Save Quotation
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
                );
            })()}
        </div>
    );
}
