import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { 
    Plus, Edit2, Trash2, Search, X, User, Car, Calendar, MapPin, 
    Printer, IndianRupee, FileText, CheckCircle, Clock, AlertTriangle, 
    ChevronRight, ArrowRight, ShieldCheck, Map, UserCheck, PlusCircle,
    Link2, ExternalLink, MessageSquare, Check, Loader2
} from 'lucide-react';
import {
    buildBookingPrefillFromQuotation,
    calculateBookingBilling,
    calculateTripNights,
    computeQuoteItem,
    createEmptyLineItem,
    createVehicleRow,
    formatCurrency,
    formatRateLabel,
    hydrateBookingDetails,
    normalizeVehicleRowsForForm,
    resolveBillFirm,
    resolveVehicleRatesForBookingType,
    round2,
    summarizeQuotation,
    syncBookingTypeQuoteItems,
    toLocalDateTimeInputValue,
} from '../utils/billing';
import FleetVehiclesSelector from './FleetVehiclesSelector';
import LineItemsEditor from './LineItemsEditor';

export default function BookingsManager({ currentUser = null, prefillLead = null, prefillQuotation = null, onConsumePrefill = null }) {
    const [bookings, setBookings] = useState([]);
    const [clients, setClients] = useState([]);
    const [drivers, setDrivers] = useState([]);
    const [vehicles, setVehicles] = useState([]);
    const [vehicleTypes, setVehicleTypes] = useState([]);
    const [bookingTypes, setBookingTypes] = useState([]);
    const [firms, setFirms] = useState([]);
    const [primaryFirm, setPrimaryFirm] = useState(null);
    const [branches, setBranches] = useState([]);

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [branchFilter, setBranchFilter] = useState('All');
    
    // Modals
    const [bookingModalOpen, setBookingModalOpen] = useState(false);
    const [allocateModalOpen, setAllocateModalOpen] = useState(false);
    const [invoiceViewOpen, setInvoiceViewOpen] = useState(false);
    const [receiptModalOpen, setReceiptModalOpen] = useState(false);

    // Active records & SMS state
    const [selectedBooking, setSelectedBooking] = useState(null);
    const [billGstInput, setBillGstInput] = useState('5');
    const [billDiscountInput, setBillDiscountInput] = useState('0');
    const [savingGst, setSavingGst] = useState(false);
    const [copiedBookingId, setCopiedBookingId] = useState(null);
    const [smsSendingState, setSmsSendingState] = useState({ id: null, type: null });
    const [smsToast, setSmsToast] = useState(null);

    // Booking form
    const [bookingForm, setBookingForm] = useState({
        id: '',
        client_id: '',
        booking_type_id: '',
        base_price: '',
        min_km_per_day: '',
        rate_per_km: '',
        night_charge: '',
        night_allowance_amount: null,
        firm_id: '',
        from_place: '',
        to_place: '',
        from_date_time: '',
        to_date_time: '',
        start_km: '',
        end_km: '',
        toll_charge: 0,
        parking_charges: [], // array of {location, amount}
        border_taxes: [], // array of {state_name, amount}
        driver_allowance: false,
        base_discount: 0,
        extra_km_discount: 0,
        discount_amount: 0,
        gst_enabled: true,
        gst_percent: 5,
        vehicles: [],
        details: [createEmptyLineItem()],
        remarks: '',
        department: '',
        status: 'Pending',
        
        // Client creation on the fly
        create_new_client: false,
        new_client_name: '',
        new_client_phone: '',
        new_client_email: '',
        new_client_address: '',
        new_client_company: '',
        new_client_gst: '',
        new_client_department: '',
    });

    // Allocation form
    const [allocForm, setAllocForm] = useState({
        driver_id: '',
        vehicle_id: '',
        status: 'Active'
    });

    // Receipt form
    const [receiptForm, setReceiptForm] = useState({
        booking_id: '',
        receipt_number: '',
        date: new Date().toISOString().split('T')[0],
        amount: 0,
        payment_mode: 'UPI',
        transaction_id: '',
        remarks: ''
    });

    useEffect(() => {
        fetchBookings();
        fetchClients();
        fetchDrivers();
        fetchVehicles();
        fetchVehicleTypes();
        fetchBookingTypes();
        fetchFirms();
        fetchPrimaryFirm();
        axios.get('/api/branches').then(res => setBranches(res.data)).catch(() => {});

        const handleFirmUpdated = (event) => {
            if (event?.detail && event.detail.name) {
                setPrimaryFirm(event.detail);
            } else {
                fetchPrimaryFirm();
            }
            fetchFirms();
        };
        window.addEventListener('firm-updated', handleFirmUpdated);
        return () => window.removeEventListener('firm-updated', handleFirmUpdated);
    }, []);

    // Open the booking modal with a client pre-filled from the handed-off lead
    useEffect(() => {
        if (prefillLead) {
            const clientPhone = prefillLead.phone ? String(prefillLead.phone).trim() : '';
            const clientName = prefillLead.client_name ? String(prefillLead.client_name).trim() : '';
            const matchedClient = clients.find(c =>
                (clientPhone && c.phone && String(c.phone).trim() === clientPhone) ||
                (clientName && c.name && c.name.toLowerCase() === clientName.toLowerCase())
            );

            setBookingForm(prev => {
                const defaultFrom = prev.from_date_time || toLocalDateTimeInputValue(new Date());
                const defaultTo = prev.to_date_time || toLocalDateTimeInputValue(new Date(Date.now() + 24 * 3600 * 1000));
                const nights = calculateTripNights(defaultFrom, defaultTo);
                const next = {
                    ...prev,
                    id: '',
                    client_id: matchedClient ? matchedClient.id : '',
                    create_new_client: !matchedClient,
                    new_client_name: matchedClient ? '' : (prefillLead.client_name || ''),
                    new_client_phone: matchedClient ? '' : (prefillLead.phone || ''),
                    new_client_email: matchedClient ? '' : (prefillLead.email || ''),
                    from_date_time: defaultFrom,
                    to_date_time: defaultTo,
                    driver_allowance: nights > 0,
                    night_allowance_amount: null,
                    remarks: prefillLead.requirements
                        ? `Lead requirements: ${prefillLead.requirements}`
                        : prev.remarks,
                };
                return {
                    ...next,
                    details: syncBookingTypeQuoteItems(next, bookingTypes, {
                        resetGstToForm: true,
                        preserveNightQty: false,
                        isBooking: true,
                        forceDistanceSync: true,
                    }),
                };
            });
            setBookingModalOpen(true);
            if (onConsumePrefill) onConsumePrefill();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [prefillLead]);

    // Open the booking modal with details pre-filled from the handed-off quotation
    useEffect(() => {
        if (prefillQuotation) {
            const prefilled = buildBookingPrefillFromQuotation(prefillQuotation, bookingTypes, clients);
            setBookingForm(prev => {
                const next = { ...prev, ...prefilled };
                return {
                    ...next,
                    details:
                        next.details && next.details.length > 0
                            ? next.details
                            : syncBookingTypeQuoteItems(next, bookingTypes, {
                                  resetGstToForm: true,
                                  isBooking: true,
                              }),
                };
            });
            setBookingModalOpen(true);
            if (onConsumePrefill) onConsumePrefill();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [prefillQuotation]);

    // Backfill default rates/client if bookingTypes/clients load after modal opens from handoff
    useEffect(() => {
        if (!bookingModalOpen || bookingForm.id) return;
        if (bookingTypes.length > 0 && !bookingForm.booking_type_id) {
            const firstBt = bookingTypes[0];
            const defaultVehicleType = firstBt.vehicle_type_rates?.[0]?.vehicle_type || vehicleTypes[0]?.name || '';
            setBookingForm(prev => {
                const defaultVehicles =
                    prev.vehicles && prev.vehicles.length > 0
                        ? prev.vehicles
                        : [
                              createVehicleRow({
                                  vehicleType: defaultVehicleType,
                                  bookingType: firstBt,
                                  fromDateTime: prev.from_date_time,
                                  toDateTime: prev.to_date_time,
                                  quantity: 1,
                                  useSameSchedule: true,
                              }),
                          ];
                const next = {
                    ...prev,
                    booking_type_id: prev.booking_type_id || firstBt.id,
                    base_price: prev.base_price !== '' ? prev.base_price : firstBt.base_price,
                    min_km_per_day: prev.min_km_per_day !== '' ? prev.min_km_per_day : firstBt.min_km_per_day,
                    rate_per_km: prev.rate_per_km !== '' ? prev.rate_per_km : firstBt.rate_per_km,
                    night_charge: prev.night_charge !== '' ? prev.night_charge : firstBt.night_charge,
                    driver_allowance: prev.driver_allowance || calculateTripNights(prev.from_date_time, prev.to_date_time) > 0,
                    vehicles: defaultVehicles,
                };
                return {
                    ...next,
                    details: syncBookingTypeQuoteItems(next, bookingTypes, { resetGstToForm: true, isBooking: true }),
                };
            });
        } else if (bookingTypes.length > 0 && bookingForm.booking_type_id && bookingForm.base_price === '') {
            const bt = bookingTypes.find(t => String(t.id) === String(bookingForm.booking_type_id));
            if (bt) {
                setBookingForm(prev => {
                    const next = {
                        ...prev,
                        base_price: prev.base_price !== '' ? prev.base_price : bt.base_price,
                        min_km_per_day: prev.min_km_per_day !== '' ? prev.min_km_per_day : bt.min_km_per_day,
                        rate_per_km: prev.rate_per_km !== '' ? prev.rate_per_km : bt.rate_per_km,
                        night_charge: prev.night_charge !== '' ? prev.night_charge : bt.night_charge,
                    };
                    return {
                        ...next,
                        details: syncBookingTypeQuoteItems(next, bookingTypes, { isBooking: true }),
                    };
                });
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bookingTypes, bookingModalOpen]);

    const fetchBookings = async () => {
        try {
            const res = await axios.get('/api/bookings');
            setBookings(res.data);
            return res.data;
        } catch (err) {
            console.error(err);
            return [];
        }
    };

    const fetchClients = async () => {
        const res = await axios.get('/api/clients');
        setClients(res.data);
    };

    const fetchDrivers = async () => {
        const res = await axios.get('/api/drivers');
        setDrivers(res.data);
    };

    const fetchVehicles = async () => {
        const res = await axios.get('/api/vehicles');
        setVehicles(res.data);
    };

    const fetchVehicleTypes = async () => {
        try {
            const res = await axios.get('/api/vehicle-types');
            setVehicleTypes(res.data || []);
        } catch (err) {
            console.error(err);
        }
    };

    const fetchBookingTypes = async () => {
        const res = await axios.get('/api/booking-types');
        setBookingTypes(res.data);
    };

    const fetchFirms = async () => {
        const res = await axios.get('/api/firms');
        setFirms(res.data);
    };

    const fetchPrimaryFirm = async () => {
        try {
            const res = await axios.get('/api/settings/firm');
            setPrimaryFirm(res.data && res.data.name ? res.data : null);
        } catch (err) {
            console.error(err);
        }
    };

    const handleOpenBillModal = (booking) => {
        setSelectedBooking(booking);
        setBillGstInput(String(booking.gst_percent ?? 5));
        setBillDiscountInput(String(booking.discount_amount ?? 0));
        setInvoiceViewOpen(true);
        fetchPrimaryFirm();
    };

    const handleUpdateBillGst = async (gstEnabled, gstPercentOverride = null, discountOverride = null) => {
        if (!selectedBooking) return;
        const parsedRate =
            gstPercentOverride !== null
                ? Math.max(0, Math.min(100, Number(gstPercentOverride) || 0))
                : Math.max(0, Math.min(100, Number(billGstInput) || 5));
        const parsedDiscount =
            discountOverride !== null
                ? Math.max(0, Number(discountOverride) || 0)
                : Math.max(0, Number(billDiscountInput) || 0);

        setSavingGst(true);
        try {
            const res = await axios.patch(`/api/bookings/${selectedBooking.id}/gst`, {
                gst_enabled: Boolean(gstEnabled),
                gst_percent: parsedRate,
                discount_amount: parsedDiscount,
            });
            const updated = res.data;
            setSelectedBooking(updated);
            setBillGstInput(String(updated.gst_percent ?? parsedRate));
            setBillDiscountInput(String(updated.discount_amount ?? parsedDiscount));
            setBookings((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        } catch (err) {
            alert('Error updating billing options.');
        } finally {
            setSavingGst(false);
        }
    };

    const getBookingSummaryOptions = (source) => {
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

    const updateBookingAndSync = (
        updates,
        { resetGstToForm = false, preserveNightQty = true, forceDistanceSync = false } = {}
    ) => {
        setBookingForm((prev) => {
            const next = { ...prev, ...updates };
            const datesChanged =
                Object.prototype.hasOwnProperty.call(updates, 'from_date_time') ||
                Object.prototype.hasOwnProperty.call(updates, 'to_date_time');

            if (datesChanged && updates.driver_allowance === undefined) {
                next.driver_allowance = calculateTripNights(next.from_date_time, next.to_date_time) > 0;
                if (updates.night_allowance_amount === undefined) {
                    next.night_allowance_amount = null;
                }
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
                isBooking: true,
                forceDistanceSync,
            });
            return { ...next, details: syncedDetails };
        });
    };

    const handleBookingTypeSelect = (btId) => {
        const bt = bookingTypes.find((t) => String(t.id) === String(btId));
        const updatedVehicles = (bookingForm.vehicles || []).map((v) => {
            const vr = resolveVehicleRatesForBookingType(bt, v.vehicle_type, v.vehicle_id);
            return {
                ...v,
                base_price: vr.base_price,
                min_km_per_day: vr.min_km_per_day,
                rate_per_km: vr.rate_per_km,
                night_charge: vr.night_charge,
            };
        });
        updateBookingAndSync(
            {
                booking_type_id: btId,
                base_price: bt ? bt.base_price : bookingForm.base_price,
                min_km_per_day: bt ? bt.min_km_per_day : bookingForm.min_km_per_day,
                rate_per_km: bt ? bt.rate_per_km : bookingForm.rate_per_km,
                night_charge: bt ? bt.night_charge : bookingForm.night_charge,
                night_allowance_amount: bookingForm.id ? bookingForm.night_allowance_amount : null,
                driver_allowance: bookingForm.id
                    ? bookingForm.driver_allowance
                    : calculateTripNights(bookingForm.from_date_time, bookingForm.to_date_time) > 0,
                vehicles: updatedVehicles,
            },
            { preserveNightQty: Boolean(bookingForm.id) }
        );
    };

    const handleAddBookingVehicle = () => {
        const bt = bookingTypes.find((t) => String(t.id) === String(bookingForm.booking_type_id)) || null;
        const defaultType = bt?.vehicle_type_rates?.[0]?.vehicle_type || vehicleTypes[0]?.name || '';
        const newRow = createVehicleRow({
            vehicleType: defaultType,
            bookingType: bt,
            fromDateTime: bookingForm.from_date_time,
            toDateTime: bookingForm.to_date_time,
            quantity: 1,
            useSameSchedule: true,
        });
        updateBookingAndSync({ vehicles: [...(bookingForm.vehicles || []), newRow] });
    };

    const handleUpdateBookingVehicle = (idx, field, value) => {
        const bt = bookingTypes.find((t) => String(t.id) === String(bookingForm.booking_type_id)) || null;
        const nextVehicles = (bookingForm.vehicles || []).map((v, i) => {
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
                const matchedVeh = vehicles.find((fv) => String(fv.id) === String(value)) || null;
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
                updated.from_date_time = bookingForm.from_date_time;
                updated.to_date_time = bookingForm.to_date_time;
                updated.driver_allowance = calculateTripNights(bookingForm.from_date_time, bookingForm.to_date_time) > 0;
            }
            if (field === 'from_date_time' || field === 'to_date_time') {
                updated.driver_allowance = calculateTripNights(updated.from_date_time, updated.to_date_time) > 0;
            }
            return updated;
        });
        updateBookingAndSync(
            { vehicles: nextVehicles },
            {
                preserveNightQty: false,
                forceDistanceSync: field === 'start_km' || field === 'end_km',
            }
        );
    };

    const handleRemoveBookingVehicle = (idx) => {
        const nextVehicles = (bookingForm.vehicles || []).filter((_, i) => i !== idx);
        updateBookingAndSync({ vehicles: nextVehicles }, { preserveNightQty: false });
    };

    const handleBookingScheduleChange = (updates) => {
        updateBookingAndSync(updates);
    };

    const handleAddBookingItem = (preset = null) => {
        setBookingForm((prev) => {
            const item = preset
                ? createEmptyLineItem(Boolean(preset.has_gst), preset.gst_percent ?? 0, preset.description)
                : createEmptyLineItem(Boolean(prev.gst_enabled), Number(prev.gst_percent ?? 5));
            return { ...prev, details: [...(prev.details || []), item] };
        });
    };

    const handleRemoveBookingItem = (index) => {
        setBookingForm((prev) => {
            const removed = prev.details[index];
            const filtered = prev.details.filter((_, i) => i !== index);
            const details = filtered.length > 0 ? filtered : [createEmptyLineItem()];
            const next = { ...prev, details };
            if (removed?.row_key === 'driver_allowance') {
                next.driver_allowance = false;
                next.night_allowance_amount = null;
            }
            return next;
        });
    };

    const handleBookingItemChange = (index, field, value) => {
        setBookingForm((prev) => {
            let overrides = {};
            const details = (prev.details || []).map((item, i) => {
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
                    if (item.row_key === 'base_package') overrides = { ...overrides, base_price: value };
                    if (item.row_key === 'extra_km') overrides = { ...overrides, rate_per_km: value };
                    if (item.row_key === 'driver_allowance') {
                        overrides = { ...overrides, night_charge: value, night_allowance_amount: null };
                    }
                }
                if (field === 'discount') {
                    if (item.row_key === 'base_package') overrides = { ...overrides, base_discount: value };
                    if (item.row_key === 'extra_km') overrides = { ...overrides, extra_km_discount: value };
                }
                if (field === 'qty' && item.row_key === 'driver_allowance') {
                    overrides = { ...overrides, night_allowance_amount: null };
                }
                return computeQuoteItem({ ...item, [field]: value }, { preserveRaw: true });
            });
            return { ...prev, ...overrides, details };
        });
    };

    // ==========================================
    // BOOKING FORM MANAGEMENT
    // ==========================================
    const handleOpenBookingModal = (booking = null) => {
        if (booking) {
            setBookingForm({
                id: booking.id,
                client_id: booking.client_id,
                booking_type_id: booking.booking_type_id || '',
                base_price: booking.base_price ?? booking.booking_type?.base_price ?? '',
                min_km_per_day: booking.min_km_per_day ?? booking.booking_type?.min_km_per_day ?? '',
                rate_per_km: booking.rate_per_km ?? booking.booking_type?.rate_per_km ?? '',
                night_charge: booking.night_charge ?? booking.booking_type?.night_charge ?? '',
                night_allowance_amount: booking.night_allowance_amount ?? null,
                firm_id: booking.firm_id || '',
                from_place: booking.from_place,
                to_place: booking.to_place,
                from_date_time: booking.from_date_time ? String(booking.from_date_time).replace(' ', 'T').slice(0, 16) : '',
                to_date_time: booking.to_date_time ? String(booking.to_date_time).replace(' ', 'T').slice(0, 16) : '',
                start_km: booking.start_km || '',
                end_km: booking.end_km || '',
                toll_charge: booking.toll_charge || 0,
                parking_charges: booking.parking_charges || [],
                border_taxes: booking.border_taxes || [],
                driver_allowance: booking.driver_allowance || false,
                base_discount: booking.base_discount ?? 0,
                extra_km_discount: booking.extra_km_discount ?? 0,
                discount_amount: booking.discount_amount ?? 0,
                gst_enabled: booking.gst_enabled !== undefined && booking.gst_enabled !== null ? Boolean(booking.gst_enabled) : true,
                gst_percent: booking.gst_percent ?? 5,
                vehicles: normalizeVehicleRowsForForm(
                    booking.vehicles,
                    booking.from_date_time ? String(booking.from_date_time).replace(' ', 'T').slice(0, 16) : '',
                    booking.to_date_time ? String(booking.to_date_time).replace(' ', 'T').slice(0, 16) : ''
                ),
                details: hydrateBookingDetails(booking, bookingTypes),
                remarks: booking.remarks || '',
                department: booking.department || '',
                status: booking.status,
                create_new_client: false
            });
        } else {
            const defaultBt = bookingTypes[0];
            const defaultVehicleType = defaultBt?.vehicle_type_rates?.[0]?.vehicle_type || vehicleTypes[0]?.name || '';
            const defaultFrom = toLocalDateTimeInputValue(new Date());
            const defaultTo = toLocalDateTimeInputValue(new Date(Date.now() + 24 * 3600 * 1000));
            const defaultNights = calculateTripNights(defaultFrom, defaultTo);
            const newForm = {
                id: '',
                client_id: '',
                booking_type_id: defaultBt?.id || '',
                base_price: defaultBt ? defaultBt.base_price : '',
                min_km_per_day: defaultBt ? defaultBt.min_km_per_day : '',
                rate_per_km: defaultBt ? defaultBt.rate_per_km : '',
                night_charge: defaultBt ? defaultBt.night_charge : '',
                night_allowance_amount: null,
                firm_id: '',
                from_place: '',
                to_place: '',
                from_date_time: defaultFrom,
                to_date_time: defaultTo,
                start_km: '',
                end_km: '',
                toll_charge: 0,
                parking_charges: [],
                border_taxes: [],
                driver_allowance: defaultNights > 0,
                base_discount: 0,
                extra_km_discount: 0,
                discount_amount: 0,
                gst_enabled: true,
                gst_percent: 5,
                vehicles: defaultBt
                    ? [
                          createVehicleRow({
                              vehicleType: defaultVehicleType,
                              bookingType: defaultBt,
                              fromDateTime: defaultFrom,
                              toDateTime: defaultTo,
                              quantity: 1,
                              useSameSchedule: true,
                          }),
                      ]
                    : [],
                details: [createEmptyLineItem()],
                remarks: '',
                department: '',
                status: 'Pending',
                create_new_client: false,
                new_client_name: '',
                new_client_phone: '',
                new_client_email: '',
                new_client_address: '',
                new_client_company: '',
                new_client_gst: '',
                new_client_department: '',
            };
            newForm.details = syncBookingTypeQuoteItems(newForm, bookingTypes, {
                resetGstToForm: true,
                preserveNightQty: false,
                isBooking: true,
                forceDistanceSync: true,
            });
            setBookingForm(newForm);
        }
        setBookingModalOpen(true);
    };

    const handleBookingSubmit = async (e) => {
        e.preventDefault();
        const summary = summarizeQuotation(
            bookingForm.details,
            0,
            bookingForm.discount_amount,
            getBookingSummaryOptions(bookingForm)
        );
        const cleanDetails = summary.items.map(
            ({ effective_gst_percent, effective_discount, last_gst_percent, ...cleanItem }) => cleanItem
        );
        const baseRow = summary.items.find((i) => i.row_key === 'base_package');
        const extraRow = summary.items.find((i) => i.row_key === 'extra_km');
        const driverRow = summary.items.find((i) => i.row_key === 'driver_allowance');

        const derivedToll = round2(
            summary.items
                .filter((i) => i.row_key === 'toll_tax' || String(i.description || '').toLowerCase().includes('toll'))
                .reduce((sum, i) => sum + Number(i.base_amount || 0), 0)
        );
        const derivedParking = summary.items
            .filter((i) => String(i.row_key || '').startsWith('parking') || String(i.description || '').toLowerCase().includes('parking'))
            .filter((i) => Number(i.base_amount || 0) > 0)
            .map((i) => ({ location: i.description, amount: round2(Number(i.base_amount || 0)) }));
        const derivedBorder = summary.items
            .filter((i) => String(i.row_key || '').startsWith('border') || String(i.description || '').toLowerCase().includes('border'))
            .filter((i) => Number(i.base_amount || 0) > 0)
            .map((i) => ({ state_name: i.description, amount: round2(Number(i.base_amount || 0)) }));

        const payload = {
            ...bookingForm,
            base_price: bookingForm.base_price === '' ? null : Number(bookingForm.base_price),
            min_km_per_day: bookingForm.min_km_per_day === '' ? null : Number(bookingForm.min_km_per_day),
            rate_per_km: bookingForm.rate_per_km === '' ? null : Number(bookingForm.rate_per_km),
            night_charge: bookingForm.night_charge === '' ? null : Number(bookingForm.night_charge),
            driver_allowance: Boolean(bookingForm.driver_allowance || (driverRow && Number(driverRow.amount) > 0)),
            night_allowance_amount:
                bookingForm.driver_allowance &&
                bookingForm.night_allowance_amount !== null &&
                bookingForm.night_allowance_amount !== undefined &&
                bookingForm.night_allowance_amount !== ''
                    ? Number(bookingForm.night_allowance_amount)
                    : null,
            toll_charge: derivedToll,
            parking_charges: derivedParking,
            border_taxes: derivedBorder,
            base_discount: baseRow ? Number(baseRow.effective_discount ?? 0) : Number(bookingForm.base_discount || 0),
            extra_km_discount: extraRow ? Number(extraRow.effective_discount ?? 0) : Number(bookingForm.extra_km_discount || 0),
            discount_amount: summary.totalDiscount,
            gst_enabled: Boolean(bookingForm.gst_enabled),
            gst_percent: Number(bookingForm.gst_percent || 0),
            vehicles: (bookingForm.vehicles || []).map((v) => ({
                vehicle_id: v.vehicle_id || null,
                vehicle_type: v.vehicle_type || null,
                driver_id: v.driver_id || null,
                vehicle_label: v.vehicle_label || null,
                quantity: Math.max(1, Number(v.quantity || 1)),
                use_same_schedule: v.use_same_schedule !== false,
                from_date_time: v.use_same_schedule !== false ? (bookingForm.from_date_time || null) : (v.from_date_time || null),
                to_date_time: v.use_same_schedule !== false ? (bookingForm.to_date_time || null) : (v.to_date_time || null),
                base_price: Number(v.base_price || 0),
                min_km_per_day: Number(v.min_km_per_day || 0),
                rate_per_km: Number(v.rate_per_km || 0),
                night_charge: Number(v.night_charge || 0),
                start_km: v.start_km === '' ? null : Number(v.start_km),
                end_km: v.end_km === '' ? null : Number(v.end_km),
                driver_allowance: Boolean(v.driver_allowance),
                night_allowance_amount: v.night_allowance_amount === '' || v.night_allowance_amount === null ? null : Number(v.night_allowance_amount),
            })),
            details: cleanDetails,
        };
        try {
            if (bookingForm.id) {
                await axios.put(`/api/bookings/${bookingForm.id}`, payload);
            } else {
                await axios.post('/api/bookings', payload);
            }
            fetchBookings();
            fetchClients(); // refresh client list in case a new client was created
            setBookingModalOpen(false);
        } catch (err) {
            alert('Error saving booking. Make sure client is selected.');
        }
    };

    const handleBookingDelete = async (id) => {
        if (window.confirm('Delete this booking permanently? All receipts will be deleted.')) {
            try {
                await axios.delete(`/api/bookings/${id}`);
                fetchBookings();
            } catch (err) {
                alert('Error deleting booking.');
            }
        }
    };

    // ==========================================
    // DRIVER & VEHICLE ALLOCATION
    // ==========================================
    const handleOpenAllocateModal = (booking) => {
        setSelectedBooking(booking);
        setAllocForm({
            driver_id: booking.driver_id || '',
            vehicle_id: booking.vehicle_id || '',
            status: booking.status === 'Pending' ? 'Active' : booking.status
        });
        setAllocateModalOpen(true);
    };

    const handleAllocateSubmit = async (e) => {
        e.preventDefault();
        try {
            await axios.put(`/api/bookings/${selectedBooking.id}/allocate`, allocForm);
            fetchBookings();
            setAllocateModalOpen(false);
        } catch (err) {
            alert('Error allocating fleet assets.');
        }
    };

    // ==========================================
    // RECEIPT / PAYMENT LOGS
    // ==========================================
    const handleOpenReceiptModal = (booking) => {
        setSelectedBooking(booking);
        setReceiptForm({
            booking_id: booking.id,
            receipt_number: 'RCPT-' + Date.now().toString().slice(-6),
            date: new Date().toISOString().split('T')[0],
            amount: '',
            payment_mode: 'UPI',
            transaction_id: '',
            remarks: ''
        });
        setReceiptModalOpen(true);
    };

    const handleReceiptSubmit = async (e) => {
        e.preventDefault();
        try {
            await axios.post('/api/receipts', receiptForm);
            const refreshedList = await fetchBookings();
            setReceiptModalOpen(false);
            if (invoiceViewOpen && selectedBooking) {
                const refreshed = refreshedList.find(b => b.id === selectedBooking.id);
                if (refreshed) setSelectedBooking(refreshed);
            }
        } catch (err) {
            alert('Error logging payment. Receipt number must be unique.');
        }
    };

    const handleDeleteReceipt = async (receiptId) => {
        if (window.confirm('Delete this payment receipt?')) {
            try {
                await axios.delete(`/api/receipts/${receiptId}`);
                const refreshedList = await fetchBookings();
                if (invoiceViewOpen && selectedBooking) {
                    const refreshed = refreshedList.find(b => b.id === selectedBooking.id);
                    if (refreshed) setSelectedBooking(refreshed);
                }
            } catch (err) {
                alert('Error deleting receipt.');
            }
        }
    };

    // ==========================================
    // PUBLIC LINK & SMS DISPATCH
    // ==========================================
    const handleCopyBookingLink = (booking) => {
        const url = booking.public_url || `${window.location.origin}/b/${booking.public_token}`;
        navigator.clipboard.writeText(url);
        setCopiedBookingId(booking.id);
        setTimeout(() => setCopiedBookingId(null), 2500);
    };

    const handleSendBookingSms = async (booking, type = 'confirmation') => {
        setSmsSendingState({ id: booking.id, type });
        try {
            const res = await axios.post(`/api/bookings/${booking.id}/send-sms`, { type });
            if (res.data?.success) {
                const label = type === 'driver_allocated' ? 'Driver Allocation' : (type === 'completed' ? 'Booking Complete' : 'Booking Confirmation');
                setSmsToast({ type: 'success', text: `${label} SMS sent to ${res.data.recipient}!` });
            } else {
                setSmsToast({ type: 'error', text: res.data?.error || 'Failed to dispatch SMS' });
            }
        } catch (err) {
            setSmsToast({ type: 'error', text: err.response?.data?.error || err.response?.data?.message || 'Error sending SMS' });
        } finally {
            setSmsSendingState({ id: null, type: null });
            setTimeout(() => setSmsToast(null), 6000);
        }
    };

    // ==========================================
    // INVOICE CALCULATOR
    // ==========================================
    const calculateBilling = (booking) => calculateBookingBilling(booking);

    // Filter
    const filteredBookings = bookings.filter(b => {
        const clientName = b.client?.name || '';
        const matchesSearch = clientName.toLowerCase().includes(search.toLowerCase()) || 
            b.from_place.toLowerCase().includes(search.toLowerCase()) ||
            b.to_place.toLowerCase().includes(search.toLowerCase()) ||
            (b.invoice_number && b.invoice_number.toLowerCase().includes(search.toLowerCase()));

        const matchesStatus = statusFilter === 'All' || b.status === statusFilter;
        const matchesBranch = branchFilter === 'All' || (b.branch_id && String(b.branch_id) === String(branchFilter));

        return matchesSearch && matchesStatus && matchesBranch;
    });

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-slate-800">Booking Desk</h2>
                    <p className="text-slate-500 text-sm">Issue bookings, allocate vehicles, log client payments, and instantly compile invoices.</p>
                </div>
                <button
                    onClick={() => handleOpenBookingModal()}
                    className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium px-4 py-2.5 rounded-lg shadow-sm transition-all text-sm w-full sm:w-auto cursor-pointer"
                >
                    <Plus size={18} /> New Booking Receipt
                </button>
            </div>

            {/* Manager scope reminder */}
            {currentUser?.role === 'manager' && (
                <div className="bg-indigo-50 border border-indigo-200/80 rounded-2xl p-4 text-xs text-indigo-900 flex items-center justify-between shadow-xs">
                    <div>
                        <span className="font-bold">Manager Mode:</span> Showing bookings managed by you for{' '}
                        <span className="font-bold underline">{currentUser?.branch?.name || 'your assigned branch'}</span>.
                    </div>
                    {currentUser?.branch?.code && (
                        <span className="font-mono font-bold bg-white text-indigo-700 px-2.5 py-1 rounded-lg border border-indigo-200 shadow-2xs">
                            {currentUser.branch.code}
                        </span>
                    )}
                </div>
            )}

            {smsToast && (
                <div className={`p-4 rounded-xl text-sm font-semibold flex items-center justify-between shadow-sm border ${
                    smsToast.type === 'success' 
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}>
                    <span>{smsToast.text}</span>
                    <button onClick={() => setSmsToast(null)} className="text-xs uppercase tracking-wider font-bold opacity-75 hover:opacity-100">
                        Dismiss
                    </button>
                </div>
            )}

            {/* Filter and Search */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg flex-1">
                    <Search className="text-slate-400" size={18} />
                    <input
                        type="text"
                        placeholder="Search by passenger name, route from/to, invoice..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="bg-transparent border-0 outline-none w-full text-slate-700 text-xs"
                    />
                </div>

                <div className="flex flex-wrap gap-2">
                    {currentUser?.role === 'super_admin' && branches.length > 0 && (
                        <select
                            value={branchFilter}
                            onChange={(e) => setBranchFilter(e.target.value)}
                            className="bg-slate-50 border border-slate-200 text-xs px-3 py-2 rounded-lg outline-none text-slate-700 font-semibold"
                        >
                            <option value="All">All Branches</option>
                            {branches.map(br => (
                                <option key={br.id} value={br.id}>
                                    {br.name} ({br.code})
                                </option>
                            ))}
                        </select>
                    )}

                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="bg-slate-50 border border-slate-200 text-xs px-3 py-2 rounded-lg outline-none text-slate-600"
                    >
                        <option value="All">All Statuses</option>
                        <option value="Pending">Pending Allocations</option>
                        <option value="Active">Active Journeys</option>
                        <option value="Completed">Completed / Billed</option>
                        <option value="Cancelled">Cancelled</option>
                    </select>
                </div>
            </div>

            {/* Booking grid */}
            {filteredBookings.length === 0 ? (
                <div className="text-center py-12 bg-white rounded-xl border border-dashed border-slate-300 text-slate-500">
                    No bookings found matching filters.
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filteredBookings.map((b) => {
                        const bill = calculateBilling(b);
                        return (
                            <div key={b.id} className="bg-white rounded-xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between overflow-hidden">
                                <div className="p-5 space-y-4">
                                    {/* Header */}
                                    <div className="flex justify-between items-start gap-2">
                                        <div className="space-y-0.5">
                                            <span className="text-[10px] uppercase font-bold text-indigo-600 font-mono">
                                                {b.booking_type?.name || 'Local'} Duty
                                            </span>
                                            <h4 className="font-bold text-slate-800 text-sm leading-snug">{b.client?.name}</h4>
                                            {b.department && <p className="text-[10px] text-slate-400">Dept: {b.department}</p>}

                                            {/* Creator Manager & Branch Info */}
                                            {(b.user || b.branch) && (
                                                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                                    {b.branch && (
                                                        <span className="text-[9px] font-bold bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-200 font-mono">
                                                            {b.branch.code}
                                                        </span>
                                                    )}
                                                    {b.user && (
                                                        <span className="text-[10px] text-slate-500 font-medium">
                                                            by {b.user.name}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                                            b.status === 'Completed' ? 'bg-emerald-50 text-emerald-700' :
                                            b.status === 'Active' ? 'bg-indigo-50 text-indigo-700' :
                                            b.status === 'Cancelled' ? 'bg-rose-50 text-rose-700' :
                                            'bg-amber-50 text-amber-700'
                                        }`}>
                                            {b.status}
                                        </span>
                                    </div>

                                    {/* Route */}
                                    <div className="bg-slate-50 rounded-lg p-3 space-y-2 border border-slate-100 text-xs">
                                        <div className="flex items-center gap-1.5 text-slate-600 font-medium">
                                            <MapPin size={13} className="text-indigo-500" />
                                            <span className="truncate">{b.from_place}</span>
                                            <ArrowRight size={12} className="text-slate-400 shrink-0" />
                                            <span className="truncate">{b.to_place}</span>
                                        </div>
                                        <div className="flex items-center gap-1.5 text-slate-400 font-mono text-[10px]">
                                            <Calendar size={12} />
                                            <span>
                                                {new Date(b.from_date_time).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Fleet assignments */}
                                    <div className="grid grid-cols-2 gap-4 text-[11px] text-slate-600">
                                        <div className="flex items-center gap-1">
                                            <Car size={13} className="text-slate-400 shrink-0" />
                                            <span className="truncate">
                                                {b.vehicles && b.vehicles.length > 0
                                                    ? b.vehicles.map((v) => `${v.quantity}× ${v.vehicle_label || v.vehicle_type || v.vehicle?.model || 'Vehicle'}`).join(', ')
                                                    : (b.vehicle?.vehicle_number || 'No Vehicle')}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <UserCheck size={13} className="text-slate-400" />
                                            <span className="truncate">{b.driver?.name || 'No Driver'}</span>
                                        </div>
                                    </div>

                                    {/* Cost/Invoice overview */}
                                    {bill && (
                                        <div className="flex justify-between items-center text-xs pt-3 border-t border-dashed border-slate-200">
                                            <div>
                                                <span className="text-slate-400 block text-[10px]">Due Amount</span>
                                                <span className="font-bold text-slate-800">₹{bill.grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                                                {bill.driverAllow > 0 && (
                                                    <span className="block text-[10px] text-indigo-600 font-medium">
                                                        Incl. Night: ₹{bill.driverAllow.toLocaleString('en-IN')}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-right">
                                                <span className="text-slate-400 block text-[10px]">Remaining Balance</span>
                                                <span className={`font-bold ${bill.balance <= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                    ₹{bill.balance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Footer actions */}
                                <div className="bg-slate-50 border-t border-slate-100 p-3 flex justify-between gap-1 text-xs">
                                    <div className="flex gap-1.5">
                                        <button
                                            onClick={() => handleOpenAllocateModal(b)}
                                            className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 hover:text-indigo-600 rounded-md font-medium transition-all"
                                        >
                                            Assign Asset
                                        </button>
                                        <button
                                            onClick={() => handleOpenBillModal(b)}
                                            className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 hover:text-indigo-600 rounded-md font-medium transition-all flex items-center gap-1"
                                        >
                                            <FileText size={12} /> Bill Details
                                        </button>
                                    </div>
                                    <div className="flex gap-1 items-center">
                                        {/* Copy Customer Public URL */}
                                        <button
                                            onClick={() => handleCopyBookingLink(b)}
                                            className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded transition-colors"
                                            title={copiedBookingId === b.id ? "Link Copied!" : "Copy Customer Public Pass URL"}
                                        >
                                            {copiedBookingId === b.id ? <Check size={14} className="text-emerald-600" /> : <Link2 size={14} />}
                                        </button>

                                        {/* Open Public Live Page */}
                                        <a
                                            href={b.public_url || `/b/${b.public_token}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
                                            title="Open Public Customer Pass View"
                                        >
                                            <ExternalLink size={14} />
                                        </a>

                                        {/* Send SMS to Customer */}
                                        <button
                                            onClick={() => handleSendBookingSms(b, b.status === 'Completed' ? 'completed' : (b.driver_id ? 'driver_allocated' : 'confirmation'))}
                                            disabled={smsSendingState.id === b.id}
                                            className="p-1.5 text-slate-400 hover:text-sky-600 hover:bg-sky-50 rounded transition-colors disabled:opacity-50"
                                            title={`Send SMS to Customer (${b.status === 'Completed' ? 'Trip Complete' : (b.driver_id ? 'Driver & Vehicle Allocated' : 'Booking Confirmation')})`}
                                        >
                                            {smsSendingState.id === b.id ? (
                                                <Loader2 size={14} className="animate-spin text-sky-600" />
                                            ) : (
                                                <MessageSquare size={14} />
                                            )}
                                        </button>

                                        <button 
                                            onClick={() => handleOpenBookingModal(b)}
                                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-100/50 rounded"
                                            title="Edit"
                                        >
                                            <Edit2 size={14} />
                                        </button>
                                        <button 
                                            onClick={() => handleBookingDelete(b.id)}
                                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-100/50 rounded"
                                            title="Delete"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Add / Edit Booking Modal */}
            {bookingModalOpen && (() => {
                const bookingSummary = summarizeQuotation(
                    bookingForm.details,
                    0,
                    bookingForm.discount_amount,
                    getBookingSummaryOptions(bookingForm)
                );
                return (
                <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-5xl shadow-xl border border-slate-100 flex flex-col overflow-hidden max-h-[95vh]">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                            <h3 className="text-base font-bold text-slate-800">
                                {bookingForm.id ? 'Modify Booking Entry' : 'Add New Booking Duty'}
                            </h3>
                            <button onClick={() => setBookingModalOpen(false)} className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg">
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleBookingSubmit} className="p-5 overflow-y-auto space-y-4">
                            {/* Client Selector or Add Client */}
                            <div className="bg-slate-50 rounded-xl p-4 border border-slate-100 space-y-3">
                                <div className="flex items-center justify-between">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Passenger / Client Information</h4>
                                    <button
                                        type="button"
                                        onClick={() => setBookingForm(prev => ({ ...prev, create_new_client: !prev.create_new_client }))}
                                        className="text-xs text-indigo-600 hover:text-indigo-700 font-semibold flex items-center gap-1"
                                    >
                                        <PlusCircle size={14} /> {bookingForm.create_new_client ? "Select Existing Client" : "Register Client on fly"}
                                    </button>
                                </div>

                                {!bookingForm.create_new_client ? (
                                    <div>
                                        <label className="block text-[11px] text-slate-400 mb-1">Select Client *</label>
                                        <select
                                            required
                                            value={bookingForm.client_id}
                                            onChange={(e) => setBookingForm({ ...bookingForm, client_id: e.target.value })}
                                            className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs outline-none focus:border-indigo-600"
                                        >
                                            <option value="">-- Choose Client --</option>
                                            {clients.map(c => (
                                                <option key={c.id} value={c.id}>{c.name} {c.company_name ? `(${c.company_name})` : ''}</option>
                                            ))}
                                        </select>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                        <div className="sm:col-span-2">
                                            <label className="block text-[11px] text-slate-400 mb-0.5">Passenger Full Name *</label>
                                            <input
                                                type="text" required
                                                value={bookingForm.new_client_name}
                                                onChange={(e) => setBookingForm({...bookingForm, new_client_name: e.target.value})}
                                                placeholder="e.g. Mukesh Kumawat"
                                                className="w-full bg-white border border-slate-200 rounded-lg p-2 outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] text-slate-400 mb-0.5">Phone Number *</label>
                                            <input
                                                type="text" required
                                                value={bookingForm.new_client_phone}
                                                onChange={(e) => setBookingForm({...bookingForm, new_client_phone: e.target.value})}
                                                placeholder="e.g. +91 9988776655"
                                                className="w-full bg-white border border-slate-200 rounded-lg p-2 outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] text-slate-400 mb-0.5">Corporate Company Name</label>
                                            <input
                                                type="text"
                                                value={bookingForm.new_client_company}
                                                onChange={(e) => setBookingForm({...bookingForm, new_client_company: e.target.value})}
                                                placeholder="e.g. TCS Pvt Ltd"
                                                className="w-full bg-white border border-slate-200 rounded-lg p-2 outline-none"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Booking configurations */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">Booking Type *</label>
                                    <select
                                        required
                                        value={bookingForm.booking_type_id}
                                        onChange={(e) => handleBookingTypeSelect(e.target.value)}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    >
                                        <option value="">-- Choose Category --</option>
                                        {bookingTypes.map(t => (
                                            <option key={t.id} value={t.id}>{t.name} (Min: {t.min_km_per_day}KM)</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">Select Billing Firm</label>
                                    <select
                                        value={bookingForm.firm_id}
                                        onChange={(e) => setBookingForm({ ...bookingForm, firm_id: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    >
                                        <option value="">-- Use Firm Setting (Default) --</option>
                                        {firms.map(f => (
                                            <option key={f.id} value={f.id}>{f.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">Department / Cost Center</label>
                                    <input
                                        type="text"
                                        value={bookingForm.department}
                                        onChange={(e) => setBookingForm({ ...bookingForm, department: e.target.value })}
                                        placeholder="e.g. HR Operations"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                            </div>

                            {/* Editable Rates (Auto-populated from Booking Type or Quotation) */}
                            {(!bookingForm.vehicles || bookingForm.vehicles.length === 0) && (
                                <div className="bg-indigo-50/40 rounded-xl p-3.5 border border-indigo-100 space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <h5 className="text-[11px] font-bold uppercase tracking-wider text-indigo-900">
                                            Trip Rates (Editable)
                                        </h5>
                                        <span className="text-[10px] text-slate-500">
                                            Auto-populated from Booking Type / Quotation
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-1">Base Price / Day (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={bookingForm.base_price}
                                                onChange={(e) => updateBookingAndSync({ base_price: e.target.value })}
                                                placeholder="0"
                                                className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-1">Min KM / Day</label>
                                            <input
                                                type="number"
                                                min="0"
                                                value={bookingForm.min_km_per_day}
                                                onChange={(e) => updateBookingAndSync({ min_km_per_day: e.target.value })}
                                                placeholder="0"
                                                className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-1">Rate / KM (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={bookingForm.rate_per_km}
                                                onChange={(e) => updateBookingAndSync({ rate_per_km: e.target.value })}
                                                placeholder="0"
                                                className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] text-slate-500 mb-1">Night Charge / Night (₹)</label>
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={bookingForm.night_charge}
                                                onChange={(e) => updateBookingAndSync({ night_charge: e.target.value, night_allowance_amount: null })}
                                                placeholder="0"
                                                className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-mono outline-none focus:border-indigo-500"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Route & Times */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">From Location *</label>
                                    <input
                                        type="text" required
                                        value={bookingForm.from_place}
                                        onChange={(e) => setBookingForm({ ...bookingForm, from_place: e.target.value })}
                                        placeholder="e.g. Connaught Place, Delhi"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">To Location *</label>
                                    <input
                                        type="text" required
                                        value={bookingForm.to_place}
                                        onChange={(e) => setBookingForm({ ...bookingForm, to_place: e.target.value })}
                                        placeholder="e.g. Taj Mahal, Agra"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">From Date Time *</label>
                                    <input
                                        type="datetime-local" required
                                        value={bookingForm.from_date_time}
                                        onChange={(e) => handleBookingScheduleChange({ from_date_time: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">To Date Time *</label>
                                    <input
                                        type="datetime-local" required
                                        value={bookingForm.to_date_time}
                                        onChange={(e) => handleBookingScheduleChange({ to_date_time: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                            </div>

                            {/* KMs and Allowance */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">Start KM (Opening Odometer)</label>
                                    <input
                                        type="number"
                                        value={bookingForm.start_km}
                                        onChange={(e) => updateBookingAndSync({ start_km: e.target.value }, { forceDistanceSync: true })}
                                        placeholder="e.g. 10200"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none font-mono"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">End KM (Closing Odometer)</label>
                                    <input
                                        type="number"
                                        value={bookingForm.end_km}
                                        onChange={(e) => updateBookingAndSync({ end_km: e.target.value }, { forceDistanceSync: true })}
                                        placeholder="e.g. 10650"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none font-mono"
                                    />
                                </div>
                                {(!bookingForm.vehicles || bookingForm.vehicles.length === 0) && (() => {
                                    const calcNights = calculateTripNights(bookingForm.from_date_time, bookingForm.to_date_time);
                                    const nightRate = Number(
                                        bookingForm.night_charge !== ''
                                            ? bookingForm.night_charge
                                            : (bookingTypes.find((t) => String(t.id) === String(bookingForm.booking_type_id))?.night_charge ?? 0)
                                    );
                                    const autoNightTotal = round2(calcNights * nightRate);
                                    const isManualNight =
                                        bookingForm.night_allowance_amount !== null &&
                                        bookingForm.night_allowance_amount !== undefined &&
                                        bookingForm.night_allowance_amount !== '';
                                    const isEditingManualNight =
                                        bookingForm.night_allowance_amount !== null &&
                                        bookingForm.night_allowance_amount !== undefined;
                                    const displayedNightTotal = isEditingManualNight
                                        ? bookingForm.night_allowance_amount
                                        : (bookingForm.driver_allowance ? String(autoNightTotal) : '0');
                                    return (
                                        <div>
                                            <label className="block text-[11px] text-slate-400 mb-1">
                                                Driver Allowance? * <span className="text-indigo-600 font-semibold">({calcNights} Night(s))</span>
                                            </label>
                                            <div className="flex flex-wrap gap-3 items-center mt-1">
                                                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                                    <input
                                                        type="radio"
                                                        name="allowance"
                                                        checked={bookingForm.driver_allowance === true}
                                                        onChange={() =>
                                                            updateBookingAndSync(
                                                                {
                                                                    driver_allowance: true,
                                                                    night_allowance_amount: calcNights === 0 ? String(nightRate) : null,
                                                                },
                                                                { preserveNightQty: false }
                                                            )
                                                        }
                                                        className="text-indigo-600 focus:ring-0"
                                                    /> Yes
                                                </label>
                                                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                                    <input
                                                        type="radio"
                                                        name="allowance"
                                                        checked={bookingForm.driver_allowance === false}
                                                        onChange={() =>
                                                            updateBookingAndSync({
                                                                driver_allowance: false,
                                                                night_allowance_amount: null,
                                                            })
                                                        }
                                                        className="text-indigo-600 focus:ring-0"
                                                    /> No
                                                </label>
                                                <div className="flex items-center gap-1 flex-1 min-w-[115px]">
                                                    <span className="text-[10px] text-slate-400">₹</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={displayedNightTotal}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            updateBookingAndSync(
                                                                {
                                                                    driver_allowance: val === '' ? calcNights > 0 : Number(val) > 0,
                                                                    night_allowance_amount: val,
                                                                },
                                                                { preserveNightQty: false }
                                                            );
                                                        }}
                                                        onBlur={(e) => {
                                                            if (e.target.value === '') {
                                                                updateBookingAndSync(
                                                                    {
                                                                        driver_allowance: calcNights > 0,
                                                                        night_allowance_amount: null,
                                                                    },
                                                                    { preserveNightQty: false }
                                                                );
                                                            }
                                                        }}
                                                        title={`Auto: ${calcNights} Night(s) × ₹${nightRate} = ₹${autoNightTotal}. Edit to override manually.`}
                                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono outline-none focus:border-indigo-500"
                                                    />
                                                    {(isManualNight || isEditingManualNight) && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                updateBookingAndSync(
                                                                    {
                                                                        driver_allowance: calcNights > 0,
                                                                        night_allowance_amount: null,
                                                                    },
                                                                    { preserveNightQty: false }
                                                                )
                                                            }
                                                            className="text-[10px] text-indigo-600 hover:underline shrink-0"
                                                            title={`Reset to auto (${calcNights} × ₹${nightRate} = ₹${autoNightTotal})`}
                                                        >
                                                            Auto
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>

                            {/* Default GST Bar */}
                            <div className="bg-slate-50 rounded-xl px-4 py-2.5 border border-slate-100 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-4 flex-wrap">
                                    <span className="text-[11px] font-semibold text-slate-600">Default Trip GST:</span>
                                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="booking_gst_enabled"
                                            checked={bookingForm.gst_enabled === true}
                                            onChange={() =>
                                                updateBookingAndSync(
                                                    {
                                                        gst_enabled: true,
                                                        gst_percent: Number(bookingForm.gst_percent) > 0 ? bookingForm.gst_percent : 5,
                                                    },
                                                    { resetGstToForm: true }
                                                )
                                            }
                                            className="text-indigo-600 focus:ring-0"
                                        /> Yes (Include GST)
                                    </label>
                                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="booking_gst_enabled"
                                            checked={bookingForm.gst_enabled === false}
                                            onChange={() =>
                                                updateBookingAndSync({ gst_enabled: false }, { resetGstToForm: true })
                                            }
                                            className="text-indigo-600 focus:ring-0"
                                        /> No (Without GST)
                                    </label>
                                    {bookingForm.gst_enabled && (
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-[11px] text-slate-400">Rate:</span>
                                            <input
                                                type="number"
                                                min="0"
                                                max="100"
                                                step="0.01"
                                                value={bookingForm.gst_percent}
                                                onChange={(e) =>
                                                    updateBookingAndSync({ gst_percent: e.target.value }, { resetGstToForm: true })
                                                }
                                                className="w-20 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs outline-none focus:border-indigo-500"
                                            />
                                            <span className="text-xs text-slate-500">%</span>
                                        </div>
                                    )}
                                </div>
                                <span className="text-[11px] text-slate-400">
                                    Each row below can also have its own Rate, Discount &amp; GST %
                                </span>
                            </div>

                            {/* Multi-Vehicle Fleet Selector */}
                            <FleetVehiclesSelector
                                vehicles={bookingForm.vehicles || []}
                                fleetOptions={vehicles}
                                vehicleTypes={vehicleTypes}
                                drivers={drivers}
                                bookingType={bookingTypes.find((t) => String(t.id) === String(bookingForm.booking_type_id)) || null}
                                isBooking={true}
                                tripFromDateTime={bookingForm.from_date_time}
                                tripToDateTime={bookingForm.to_date_time}
                                onAddVehicle={handleAddBookingVehicle}
                                onUpdateVehicle={handleUpdateBookingVehicle}
                                onRemoveVehicle={handleRemoveBookingVehicle}
                            />

                            {/* Quotation-style Row & Column Line Items Editor */}
                            <LineItemsEditor
                                title="Booking Charges Details"
                                subtitle="Add multiple rows (toll tax, parking, border entry, extra duties), and edit Qty, Rate, Discount & GST % per row."
                                items={bookingForm.details}
                                summary={bookingSummary}
                                totalDiscount={bookingForm.discount_amount}
                                onAddItem={handleAddBookingItem}
                                onChangeItem={handleBookingItemChange}
                                onRemoveItem={handleRemoveBookingItem}
                                onTotalDiscountChange={(val) =>
                                    setBookingForm((prev) => ({ ...prev, discount_amount: val }))
                                }
                            />

                            {/* Remarks & status */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-100 pt-4">
                                <div className="sm:col-span-2">
                                    <label className="block text-[11px] text-slate-400 mb-1">Remarks / Driver Instructions</label>
                                    <input
                                        type="text"
                                        value={bookingForm.remarks || ''}
                                        onChange={(e) => setBookingForm({ ...bookingForm, remarks: e.target.value })}
                                        placeholder="Add pickup details or requirements..."
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">Journey Status *</label>
                                    <select
                                        value={bookingForm.status}
                                        onChange={(e) => setBookingForm({ ...bookingForm, status: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    >
                                        <option value="Pending">Pending Assignment</option>
                                        <option value="Active">Active Journey</option>
                                        <option value="Completed">Completed / Issue Invoice</option>
                                        <option value="Cancelled">Cancelled</option>
                                    </select>
                                </div>
                            </div>

                            <div className="border-t border-slate-100 pt-4 flex justify-end gap-3 bg-slate-50/50 p-4 -m-5 mt-2 rounded-b-xl">
                                <button
                                    type="button"
                                    onClick={() => setBookingModalOpen(false)}
                                    className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 text-xs font-semibold transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-xs transition-colors"
                                >
                                    Save Booking Receipt
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
                );
            })()}

            {/* Asset Allocation Modal */}
            {allocateModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-md shadow-xl border border-slate-100 flex flex-col overflow-hidden max-h-[90vh]">
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-800">Assign Driver & Vehicle</h3>
                            <button onClick={() => setAllocateModalOpen(false)} className="p-1 text-slate-400 hover:bg-slate-50 rounded-lg">
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleAllocateSubmit} className="p-5 space-y-4">
                            <div>
                                <label className="block text-[11px] text-slate-400 mb-1">Select Available Vehicle</label>
                                <select
                                    value={allocForm.vehicle_id}
                                    onChange={(e) => setAllocForm({ ...allocForm, vehicle_id: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                >
                                    <option value="">-- Choose Vehicle --</option>
                                    {vehicles.filter(v => v.status === 'active').map(v => (
                                        <option key={v.id} value={v.id}>{v.brand} {v.model} ({v.vehicle_number})</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[11px] text-slate-400 mb-1">Select Available Driver</label>
                                <select
                                    value={allocForm.driver_id}
                                    onChange={(e) => setAllocForm({ ...allocForm, driver_id: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                >
                                    <option value="">-- Choose Driver --</option>
                                    {drivers.filter(d => d.status === 'active').map(d => (
                                        <option key={d.id} value={d.id}>{d.name} ({d.phone})</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[11px] text-slate-400 mb-1">Update Status</label>
                                <select
                                    value={allocForm.status}
                                    onChange={(e) => setAllocForm({ ...allocForm, status: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                >
                                    <option value="Pending">Pending Assignment</option>
                                    <option value="Active">Dispatch / Active Journey</option>
                                    <option value="Completed">Trip Completed</option>
                                </select>
                            </div>

                            <div className="border-t border-slate-100 pt-4 flex justify-end gap-3">
                                <button
                                    type="button"
                                    onClick={() => setAllocateModalOpen(false)}
                                    className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 text-xs font-semibold"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-xs"
                                >
                                    Confirm Dispatch
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Billing Invoice & Payments Split-screen Dialog */}
            {invoiceViewOpen && selectedBooking && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-4xl shadow-2xl border border-slate-100 flex flex-col overflow-hidden h-[90vh]">
                        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 no-print">
                            <span className="text-sm font-semibold text-slate-700">Billing Desk: {selectedBooking.client?.name}</span>
                            <div className="flex gap-2">
                                <button
                                    onClick={() => window.print()}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold"
                                >
                                    <Printer size={13} /> Print Invoice
                                </button>
                                <button
                                    onClick={() => setInvoiceViewOpen(false)}
                                    className="p-1.5 border border-slate-200 text-slate-500 rounded-lg hover:bg-slate-100"
                                >
                                    <X size={15} />
                                </button>
                            </div>
                        </div>

                        {/* Customer Public Link & SMS Bar */}
                        <div className="bg-indigo-50/70 border-b border-indigo-100 p-3 flex flex-wrap items-center justify-between gap-3 no-print">
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-900 bg-white px-2 py-0.5 rounded border border-indigo-200">
                                    Customer Public Link
                                </span>
                                <span className="font-mono text-xs text-indigo-700 truncate max-w-xs sm:max-w-md">
                                    {selectedBooking.public_url || `${window.location.origin}/b/${selectedBooking.public_token}`}
                                </span>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    onClick={() => handleCopyBookingLink(selectedBooking)}
                                    className="px-3 py-1.5 bg-white hover:bg-slate-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs"
                                >
                                    {copiedBookingId === selectedBooking.id ? <Check size={14} className="text-emerald-600" /> : <Link2 size={14} />}
                                    {copiedBookingId === selectedBooking.id ? 'Copied URL!' : 'Copy Link'}
                                </button>

                                <a
                                    href={selectedBooking.public_url || `/b/${selectedBooking.public_token}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs"
                                >
                                    <ExternalLink size={14} /> Open Live Page
                                </a>

                                <button
                                    onClick={() => handleSendBookingSms(selectedBooking, selectedBooking.status === 'Completed' ? 'completed' : (selectedBooking.driver_id ? 'driver_allocated' : 'confirmation'))}
                                    disabled={smsSendingState.id === selectedBooking.id}
                                    className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 shadow-2xs"
                                >
                                    {smsSendingState.id === selectedBooking.id ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                                    Send SMS to Guest
                                </button>
                            </div>
                        </div>

                        {/* Bill GST Option Bar (No Print) */}
                        <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 no-print">
                            <div className="flex items-center gap-3 flex-wrap">
                                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        disabled={savingGst}
                                        checked={selectedBooking.gst_enabled !== undefined && selectedBooking.gst_enabled !== null ? Boolean(selectedBooking.gst_enabled) : true}
                                        onChange={(e) => handleUpdateBillGst(e.target.checked)}
                                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                    />
                                    Apply GST on Bill
                                </label>

                                {(selectedBooking.gst_enabled !== undefined && selectedBooking.gst_enabled !== null ? Boolean(selectedBooking.gst_enabled) : true) ? (
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {[5, 12, 18].map((rate) => {
                                            const active = Number(selectedBooking.gst_percent ?? 5) === rate;
                                            return (
                                                <button
                                                    key={rate}
                                                    type="button"
                                                    disabled={savingGst}
                                                    onClick={() => handleUpdateBillGst(true, rate)}
                                                    className={`px-2 py-0.5 rounded text-[11px] font-bold border transition-colors ${
                                                        active
                                                            ? 'bg-indigo-600 text-white border-indigo-600'
                                                            : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                                                    }`}
                                                >
                                                    {rate}%
                                                </button>
                                            );
                                        })}
                                        <div className="flex items-center gap-1 ml-1">
                                            <input
                                                type="number"
                                                min="0"
                                                max="100"
                                                step="0.01"
                                                value={billGstInput}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setBillGstInput(val);
                                                    setSelectedBooking((prev) => ({
                                                        ...prev,
                                                        gst_enabled: true,
                                                        gst_percent: val === '' ? 0 : Number(val),
                                                    }));
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        handleUpdateBillGst(true, billGstInput);
                                                    }
                                                }}
                                                className="w-16 bg-white border border-slate-200 rounded px-2 py-0.5 text-xs outline-none focus:border-indigo-500"
                                            />
                                            <span className="text-[11px] text-slate-500">%</span>
                                            <button
                                                type="button"
                                                disabled={savingGst}
                                                onClick={() => handleUpdateBillGst(true, billGstInput)}
                                                className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[11px] font-semibold"
                                            >
                                                {savingGst ? 'Saving...' : 'Apply'}
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <span className="text-[11px] font-semibold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded">
                                        No GST Applied
                                    </span>
                                )}
                                <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] font-semibold text-slate-600">Total Disc (₹):</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={billDiscountInput}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setBillDiscountInput(val);
                                            setSelectedBooking((prev) => ({
                                                ...prev,
                                                discount_amount: val === '' ? 0 : Number(val),
                                            }));
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleUpdateBillGst(
                                                    selectedBooking.gst_enabled !== undefined && selectedBooking.gst_enabled !== null ? Boolean(selectedBooking.gst_enabled) : true,
                                                    billGstInput,
                                                    billDiscountInput
                                                );
                                            }
                                        }}
                                        className="w-20 bg-white border border-slate-200 rounded px-2 py-0.5 text-xs outline-none focus:border-indigo-500 font-mono"
                                    />
                                    <button
                                        type="button"
                                        disabled={savingGst}
                                        onClick={() => handleUpdateBillGst(
                                            selectedBooking.gst_enabled !== undefined && selectedBooking.gst_enabled !== null ? Boolean(selectedBooking.gst_enabled) : true,
                                            billGstInput,
                                            billDiscountInput
                                        )}
                                        className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[11px] font-semibold"
                                    >
                                        {savingGst ? 'Saving...' : 'Save'}
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Content Area */}
                        <div className="flex-1 overflow-hidden flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-slate-100">
                            {/* Invoice Sheet column */}
                            <div className="flex-1 overflow-y-auto p-6 bg-white print-area">
                                {(() => {
                                    const bill = calculateBilling(selectedBooking);
                                    const firm = resolveBillFirm(selectedBooking, primaryFirm, firms);
                                    return (
                                        <div className="space-y-6 text-xs text-slate-700">
                                            {/* Invoice Header (Dynamic from Firm Setting) */}
                                            <div className="flex justify-between items-start gap-6 border-b border-slate-200 pb-5">
                                                <div>
                                                    <img
                                                        src={firm.logo || '/images/logo.webp'}
                                                        alt={firm.name || 'Rover Rajasthan'}
                                                        className="h-14 object-contain mb-2"
                                                    />
                                                    <h2 className="text-lg font-extrabold text-slate-800">{firm.name || 'Rover Rajasthan'}</h2>
                                                    {firm.address && (
                                                        <p className="text-slate-500 text-[10px] max-w-[260px] leading-relaxed mt-1 whitespace-pre-line">
                                                            {firm.address}
                                                        </p>
                                                    )}
                                                    {firm.phone && (
                                                        <p className="text-slate-600 text-[10px] mt-1">
                                                            Phone: <span className="font-semibold text-slate-800">{firm.phone}</span>
                                                        </p>
                                                    )}
                                                    {firm.email && (
                                                        <p className="text-slate-600 text-[10px]">
                                                            Email: <span className="font-semibold text-slate-800">{firm.email}</span>
                                                        </p>
                                                    )}
                                                    {firm.gst_number && (
                                                        <p className="text-[10px] text-slate-500 font-mono mt-1">GSTIN: {firm.gst_number}</p>
                                                    )}
                                                    {firm.pan_number && (
                                                        <p className="text-[10px] text-slate-500 font-mono">PAN: {firm.pan_number}</p>
                                                    )}
                                                </div>
                                                <div className="text-right">
                                                    <h1 className="text-xl font-black text-indigo-600 tracking-wider">DUTY INVOICE</h1>
                                                    <p className="font-mono text-slate-700 mt-1">Invoice: {selectedBooking.invoice_number || `DRAFT-${selectedBooking.id}`}</p>
                                                    <p className="text-slate-400 text-[9px]">Date: {selectedBooking.invoice_date || new Date().toISOString().split('T')[0]}</p>
                                                </div>
                                            </div>

                                            {/* Addresses */}
                                            <div className="grid grid-cols-2 gap-8 border-b border-slate-100 pb-4">
                                                <div>
                                                    <span className="text-slate-400 font-bold block uppercase text-[9px] mb-1">Billed To:</span>
                                                    <span className="font-bold text-slate-800 text-xs">{selectedBooking.client?.name}</span>
                                                    {selectedBooking.client?.company_name && <p className="text-slate-600">{selectedBooking.client.company_name}</p>}
                                                    <p className="text-slate-500 mt-1">{selectedBooking.client?.phone}</p>
                                                    {selectedBooking.client?.gst_number && (
                                                        <p className="text-[10px] font-mono text-slate-400 mt-0.5">GSTIN: {selectedBooking.client.gst_number}</p>
                                                    )}
                                                </div>
                                                <div className="text-right">
                                                    <span className="text-slate-400 font-bold block uppercase text-[9px] mb-1">Route details:</span>
                                                    <span className="font-semibold text-slate-800">{selectedBooking.from_place} to {selectedBooking.to_place}</span>
                                                    <p className="text-slate-500 mt-1">
                                                        Time: {new Date(selectedBooking.from_date_time).toLocaleDateString('en-IN')} - {new Date(selectedBooking.to_date_time).toLocaleDateString('en-IN')}
                                                    </p>
                                                    <p className="text-slate-500 mt-0.5">Duration: {bill.days} Day(s)</p>
                                                </div>
                                            </div>

                                            {/* Odometer calculation stats */}
                                            <div className="grid grid-cols-4 bg-slate-50 rounded-lg p-3 text-center divide-x divide-slate-200 border border-slate-100">
                                                <div>
                                                    <span className="text-slate-400 block text-[9px] uppercase font-bold">Start KM</span>
                                                    <span className="font-bold font-mono text-slate-800 text-xs">{selectedBooking.start_km || 'N/A'}</span>
                                                </div>
                                                <div>
                                                    <span className="text-slate-400 block text-[9px] uppercase font-bold">End KM</span>
                                                    <span className="font-bold font-mono text-slate-800 text-xs">{selectedBooking.end_km || 'N/A'}</span>
                                                </div>
                                                <div>
                                                    <span className="text-slate-400 block text-[9px] uppercase font-bold">Total KMs</span>
                                                    <span className="font-bold font-mono text-slate-800 text-xs">{selectedBooking.start_km && selectedBooking.end_km ? bill.distance : 'Calculating'}</span>
                                                </div>
                                                <div>
                                                    <span className="text-slate-400 block text-[9px] uppercase font-bold">Assigned Car</span>
                                                    <span className="font-bold text-slate-800 text-xs truncate max-w-[80px] inline-block">{selectedBooking.vehicle?.vehicle_number || 'N/A'}</span>
                                                </div>
                                            </div>

                                            {/* Bill Items */}
                                            <table className="w-full text-left border-collapse text-xs mt-3">
                                                <thead>
                                                    <tr className="bg-slate-100 border-b border-slate-200">
                                                        <th className="p-2.5 font-bold text-slate-600">Charge Head Description</th>
                                                        <th className="p-2.5 font-bold text-slate-600 text-center">Unit / Days</th>
                                                        <th className="p-2.5 font-bold text-slate-600 text-right">Rate (₹)</th>
                                                        <th className="p-2.5 font-bold text-slate-600 text-right">Disc. (₹)</th>
                                                        <th className="p-2.5 font-bold text-slate-600 text-center">GST</th>
                                                        <th className="p-2.5 font-bold text-slate-600 text-right">Amount (₹)</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {bill.items.map((item, idx) => (
                                                        <tr key={idx}>
                                                            <td className="p-2.5 font-medium text-slate-700">{item.description}</td>
                                                            <td className="p-2.5 text-center">{item.qty}</td>
                                                            <td className="p-2.5 text-right">{Number(item.rate || 0).toFixed(2)}</td>
                                                            <td className="p-2.5 text-right text-rose-600">
                                                                {Number(item.effective_discount ?? item.discount ?? 0) > 0
                                                                    ? `-${Number(item.effective_discount ?? item.discount).toFixed(2)}`
                                                                    : '-'}
                                                            </td>
                                                            <td className="p-2.5 text-center text-[10px] font-semibold text-slate-600">
                                                                {item.has_gst && Number(item.effective_gst_percent ?? item.gst_percent ?? 0) > 0 ? (
                                                                    `${formatRateLabel(item.effective_gst_percent ?? item.gst_percent)}%`
                                                                ) : (
                                                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px]">No GST</span>
                                                                )}
                                                            </td>
                                                            <td className="p-2.5 text-right font-semibold">{Number(item.base_amount ?? item.amount ?? 0).toFixed(2)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>

                                            {/* Calculations */}
                                            <div className="border-t border-slate-200 pt-3 space-y-1.5 text-right font-mono text-[11px]">
                                                {bill.rowDiscountTotal > 0 && (
                                                    <div className="flex justify-between text-rose-600">
                                                        <span>Row Discounts Applied:</span>
                                                        <span className="font-semibold">- ₹{bill.rowDiscountTotal.toFixed(2)}</span>
                                                    </div>
                                                )}
                                                {bill.minBaseAdjustment > 0 && (
                                                    <div className="flex justify-between text-amber-700">
                                                        <span>Min. Base Price Adjustment (Floor ₹{bill.minBasePrice.toFixed(2)}):</span>
                                                        <span className="font-semibold">+ ₹{bill.minBaseAdjustment.toFixed(2)}</span>
                                                    </div>
                                                )}
                                                <div className="flex justify-between">
                                                    <span className="text-slate-400">Taxable Service Charges:</span>
                                                    <span className="font-semibold text-slate-700">₹{bill.taxableSubtotal.toFixed(2)}</span>
                                                </div>
                                                {bill.nonTaxableCharges > 0 && (
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-400">Non-GST Charges (Toll / Park / Border / Driver):</span>
                                                        <span className="font-semibold text-slate-700">₹{bill.nonTaxableCharges.toFixed(2)}</span>
                                                    </div>
                                                )}
                                                <div className="flex justify-between">
                                                    <span className="text-slate-400">Duty Subtotal:</span>
                                                    <span className="font-semibold text-slate-700">₹{bill.subtotal.toFixed(2)}</span>
                                                </div>
                                                {bill.totalGst > 0 && bill.breakdown && bill.breakdown.length > 0 ? (
                                                    bill.breakdown.length === 1 ? (
                                                        <>
                                                            <div className="flex justify-between">
                                                                <span className="text-slate-400">
                                                                    CGST ({formatRateLabel(bill.breakdown[0].rate / 2)}% on ₹{Number(bill.breakdown[0].taxableAmount ?? bill.breakdown[0].taxable_amount ?? 0).toFixed(2)}):
                                                                </span>
                                                                <span className="font-semibold text-slate-700">₹{bill.cgst.toFixed(2)}</span>
                                                            </div>
                                                            <div className="flex justify-between">
                                                                <span className="text-slate-400">
                                                                    SGST ({formatRateLabel(bill.breakdown[0].rate / 2)}% on ₹{Number(bill.breakdown[0].taxableAmount ?? bill.breakdown[0].taxable_amount ?? 0).toFixed(2)}):
                                                                </span>
                                                                <span className="font-semibold text-slate-700">₹{bill.sgst.toFixed(2)}</span>
                                                            </div>
                                                        </>
                                                    ) : (
                                                        bill.breakdown.map((grp) => (
                                                            <div key={grp.rateLabel} className="flex justify-between">
                                                                <span className="text-slate-400">
                                                                    GST ({grp.rateLabel}% on ₹{Number(grp.taxableAmount).toFixed(2)}):
                                                                </span>
                                                                <span className="font-semibold text-slate-700">₹{Number(grp.gstAmount).toFixed(2)}</span>
                                                            </div>
                                                        ))
                                                    )
                                                ) : (
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-400">Tax (GST):</span>
                                                        <span className="font-medium text-slate-500">Not Applicable (No GST)</span>
                                                    </div>
                                                )}
                                                {bill.totalDiscount > 0 && (
                                                    <div className="flex justify-between text-rose-600">
                                                        <span>Total Bill Discount:</span>
                                                        <span className="font-semibold">- ₹{bill.totalDiscount.toFixed(2)}</span>
                                                    </div>
                                                )}
                                                <div className="flex justify-between border-t border-dashed border-slate-200 pt-2 font-bold text-xs">
                                                    <span>Grand Total Due:</span>
                                                    <span className="text-slate-900">₹{bill.grandTotal.toFixed(2)}</span>
                                                </div>
                                                <div className="flex justify-between text-emerald-600">
                                                    <span>Total Paid Received:</span>
                                                    <span>- ₹{bill.paid.toFixed(2)}</span>
                                                </div>
                                                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-sm">
                                                    <span>Outstanding Balance:</span>
                                                    <span className={bill.balance <= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                                        ₹{bill.balance.toFixed(2)}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Bank transfer info */}
                                            {(firm.bank_name || firm.bank_account_no || firm.bank_ifsc) && (
                                                <div className="bg-slate-50 border border-slate-100 rounded-lg p-3 text-[10px] text-slate-500 space-y-0.5">
                                                    <span className="font-bold text-slate-700 uppercase tracking-wider block mb-1">Direct Bank Transfer Details</span>
                                                    {firm.bank_name && <div className="flex justify-between"><span>Bank:</span><span>{firm.bank_name}</span></div>}
                                                    {firm.bank_account_no && <div className="flex justify-between"><span>Account Number:</span><span>{firm.bank_account_no}</span></div>}
                                                    {firm.bank_ifsc && <div className="flex justify-between"><span>IFSC Code:</span><span>{firm.bank_ifsc}</span></div>}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                            </div>

                            {/* Receipts sidebar column */}
                            <div className="w-full md:w-80 bg-slate-50/50 p-6 space-y-5 no-print flex flex-col justify-between">
                                <div className="space-y-4">
                                    <div className="flex justify-between items-center">
                                        <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">Payments Log</h4>
                                        <button
                                            onClick={() => handleOpenReceiptModal(selectedBooking)}
                                            className="text-[10px] bg-emerald-50 text-emerald-600 font-semibold px-2 py-1 rounded hover:bg-emerald-100 border border-emerald-100"
                                        >
                                            + Add Receipt
                                        </button>
                                    </div>

                                    <div className="space-y-2 overflow-y-auto max-h-[40vh] pr-1">
                                        {selectedBooking.receipts?.length === 0 ? (
                                            <p className="text-xs text-slate-400 text-center py-6">No payments received for this trip.</p>
                                        ) : (
                                            selectedBooking.receipts?.map((receipt) => (
                                                <div key={receipt.id} className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-1.5 relative group">
                                                    <div className="flex justify-between items-start">
                                                        <div className="font-semibold text-slate-800 font-mono text-[10px]">{receipt.receipt_number}</div>
                                                        <button 
                                                            onClick={() => handleDeleteReceipt(receipt.id)}
                                                            className="text-slate-400 hover:text-rose-600 opacity-0 group-hover:opacity-100 transition-all"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                    <div className="flex justify-between items-center font-bold text-emerald-700">
                                                        <span>₹{Number(receipt.amount).toLocaleString('en-IN')}</span>
                                                        <span className="bg-emerald-50 text-[9px] px-1.5 py-0.5 rounded uppercase">{receipt.payment_mode}</span>
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 flex justify-between">
                                                        <span>{new Date(receipt.date).toLocaleDateString('en-IN')}</span>
                                                        <span className="truncate max-w-[80px] font-mono">{receipt.transaction_id || 'N/A'}</span>
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>

                                <button
                                    onClick={() => setInvoiceViewOpen(false)}
                                    className="w-full bg-slate-800 text-white font-medium py-2 rounded-lg text-xs hover:bg-slate-900 transition-colors"
                                >
                                    Close Billing Dashboard
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Log Receipt Modal */}
            {receiptModalOpen && selectedBooking && (
                <div className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-sm shadow-xl border border-slate-100 flex flex-col overflow-hidden max-h-[90vh]">
                        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Log Payment Receipt</h3>
                            <button onClick={() => setReceiptModalOpen(false)} className="p-1 text-slate-400 hover:bg-slate-50 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleReceiptSubmit} className="p-4 space-y-3">
                            <div>
                                <label className="block text-[10px] text-slate-400 mb-0.5">Receipt Voucher Number *</label>
                                <input
                                    type="text" required
                                    value={receiptForm.receipt_number}
                                    onChange={(e) => setReceiptForm({...receiptForm, receipt_number: e.target.value})}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs font-mono outline-none"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-xs">
                                <div>
                                    <label className="block text-[10px] text-slate-400 mb-0.5">Receipt Date *</label>
                                    <input
                                        type="date" required
                                        value={receiptForm.date}
                                        onChange={(e) => setReceiptForm({...receiptForm, date: e.target.value})}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] text-slate-400 mb-0.5">Amount (₹) *</label>
                                    <input
                                        type="number" required min="0.01" step="0.01"
                                        value={receiptForm.amount}
                                        onChange={(e) => setReceiptForm({...receiptForm, amount: parseFloat(e.target.value) || 0})}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-xs">
                                <div>
                                    <label className="block text-[10px] text-slate-400 mb-0.5">Payment Method *</label>
                                    <select
                                        value={receiptForm.payment_mode}
                                        onChange={(e) => setReceiptForm({...receiptForm, payment_mode: e.target.value})}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                    >
                                        <option value="UPI">UPI / GPay / PhonePe</option>
                                        <option value="Cash">Cash Payments</option>
                                        <option value="Net Banking">IMPS / NEFT Transfer</option>
                                        <option value="Card">Debit / Credit Card</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[10px] text-slate-400 mb-0.5">Transaction ID Reference</label>
                                    <input
                                        type="text"
                                        value={receiptForm.transaction_id}
                                        onChange={(e) => setReceiptForm({...receiptForm, transaction_id: e.target.value})}
                                        placeholder="e.g. TXN10029302"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none font-mono"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] text-slate-400 mb-0.5">Remarks</label>
                                <input
                                    type="text"
                                    value={receiptForm.remarks}
                                    onChange={(e) => setReceiptForm({...receiptForm, remarks: e.target.value})}
                                    placeholder="e.g. Received advance booking amount..."
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 text-xs outline-none"
                                />
                            </div>

                            <div className="border-t border-slate-100 pt-3 flex justify-end gap-2 text-xs font-semibold">
                                <button
                                    type="button"
                                    onClick={() => setReceiptModalOpen(false)}
                                    className="px-3.5 py-1.5 border border-slate-200 text-slate-500 rounded-lg hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg"
                                >
                                    Issue Receipt
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
