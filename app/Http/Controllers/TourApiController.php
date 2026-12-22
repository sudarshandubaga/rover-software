<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use App\Models\Booking;
use App\Models\BookingType;
use App\Models\BookingTypeVehicleRate;
use App\Models\BookingTypeVehicleTypeRate;
use App\Models\BookingVehicle;
use App\Models\Branch;
use App\Models\Client;
use App\Models\Department;
use App\Models\Driver;
use App\Models\Event;
use App\Models\Firm;
use App\Models\Followup;
use App\Models\Lead;
use App\Models\Quotation;
use App\Models\QuotationVehicle;
use App\Models\Receipt;
use App\Models\SmsLog;
use App\Models\Vehicle;
use App\Models\VehicleType;
use App\Services\EnquirySyncService;
use App\Services\SmsService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class TourApiController extends Controller
{
    /**
     * Apply role-based data scoping:
     * - Managers can only see data added by them (user_id = Auth::id())
     * - Super Admins can see all data added by anyone (and optionally filter by manager_id or branch_id)
     */
    protected function applyScoping($query, Request $request)
    {
        $user = $request->user();
        if ($user && $user->isManager()) {
            $query->where('user_id', $user->id);
        } elseif ($user && $user->isSuperAdmin()) {
            if ($request->has('manager_id') && !empty($request->manager_id)) {
                $query->where('user_id', $request->manager_id);
            }
            if ($request->has('branch_id') && !empty($request->branch_id)) {
                $query->where('branch_id', $request->branch_id);
            }
        }
        return $query;
    }

    /**
     * Ensure a manager can only mutate data created by them.
     */
    protected function checkOwnership($model, Request $request, string $entityName = 'record')
    {
        $user = $request->user();
        if ($user && $user->isManager()) {
            if ($model->user_id && $model->user_id != $user->id) {
                abort(403, "Unauthorized: You can only manage {$entityName}s created by you.");
            }
        }
    }

    // ==========================================
    // DASHBOARD STATS
    // ==========================================
    public function dashboardStats(Request $request)
    {
        $user = $request->user();
        $isManager = $user && $user->isManager();
        app(EnquirySyncService::class)->syncBookingEnquiries();

        $activeBookingsQuery = Booking::whereIn('status', ['Pending', 'Active']);
        $vehiclesQuery = Vehicle::query();
        $driversQuery = Driver::where('status', 'active');
        $leadsQuery = Lead::whereNotIn('status', ['Converted', 'Lost']);
        $receiptsQuery = Receipt::whereMonth('date', Carbon::now()->month)->whereYear('date', Carbon::now()->year);
        $trendsQuery = Booking::select(
            DB::raw('count(*) as count'),
            DB::raw("DATE_FORMAT(from_date_time, '%Y-%m') as month")
        );

        if ($isManager) {
            $activeBookingsQuery->where('user_id', $user->id);
            $vehiclesQuery->where('user_id', $user->id);
            $driversQuery->where('user_id', $user->id);
            $leadsQuery->where(function ($q) use ($user) {
                $q->where('user_id', $user->id)
                    ->orWhere(function ($sub) {
                        $sub->whereNull('user_id')->whereNotNull('external_enquiry_id');
                    });
            });
            $receiptsQuery->where('user_id', $user->id);
            $trendsQuery->where('user_id', $user->id);

            $pendingFollowups = Followup::where('status', 'Pending')
                ->whereDate('date_time', '<=', Carbon::today())
                ->whereHas('lead', function ($q) use ($user) {
                    $q->where('user_id', $user->id);
                })
                ->count();
        } else {
            // Super Admin filters (if provided)
            if ($request->has('manager_id') && !empty($request->manager_id)) {
                $mId = $request->manager_id;
                $activeBookingsQuery->where('user_id', $mId);
                $vehiclesQuery->where('user_id', $mId);
                $driversQuery->where('user_id', $mId);
                $leadsQuery->where('user_id', $mId);
                $receiptsQuery->where('user_id', $mId);
                $trendsQuery->where('user_id', $mId);
            }
            if ($request->has('branch_id') && !empty($request->branch_id)) {
                $bId = $request->branch_id;
                $activeBookingsQuery->where('branch_id', $bId);
                $vehiclesQuery->where('branch_id', $bId);
                $driversQuery->where('branch_id', $bId);
                $leadsQuery->where('branch_id', $bId);
            }

            $pendingFollowups = Followup::where('status', 'Pending')
                ->whereDate('date_time', '<=', Carbon::today())
                ->count();
        }

        $activeBookings = $activeBookingsQuery->count();
        $totalVehicles = $vehiclesQuery->count();
        $activeDrivers = $driversQuery->count();
        $openLeads = $leadsQuery->count();
        $currentMonthReceipts = $receiptsQuery->sum('amount');
        $bookingTrends = $trendsQuery->groupBy('month')->orderBy('month', 'desc')->limit(6)->get();

        return response()->json([
            'active_bookings' => $activeBookings,
            'total_vehicles' => $totalVehicles,
            'active_drivers' => $activeDrivers,
            'open_leads' => $openLeads,
            'pending_followups' => $pendingFollowups,
            'monthly_revenue' => $currentMonthReceipts,
            'booking_trends' => $bookingTrends
        ]);
    }

    // ==========================================
    // FIRM CRUD
    // ==========================================
    public function getFirms()
    {
        return response()->json(Firm::orderBy('name')->get());
    }

    public function storeFirm(Request $request)
    {
        $validated = $request->validate(Firm::validationRules());

        $firm = Firm::create($validated);
        return response()->json($firm, 201);
    }

    public function updateFirm(Request $request, Firm $firm)
    {
        $validated = $request->validate(Firm::validationRules());

        $firm->update($validated);
        return response()->json($firm);
    }

    public function destroyFirm(Firm $firm)
    {
        $firm->delete();
        return response()->json(['message' => 'Firm deleted successfully']);
    }

    // ==========================================
    // DRIVER CRUD
    // ==========================================
    public function getDrivers(Request $request)
    {
        $query = Driver::with(['firm', 'user:id,name,username', 'branch:id,name,code']);
        $this->applyScoping($query, $request);
        return response()->json($query->orderBy('name')->get());
    }

    public function storeDriver(Request $request)
    {
        $validated = $request->validate([
            'firm_id' => 'nullable|exists:firms,id',
            'name' => 'required|string|max:255',
            'phone' => 'required|string|max:20',
            'email' => 'nullable|email|max:255',
            'license_number' => 'nullable|string|max:50',
            'license_expiry' => 'nullable|date',
            'address' => 'nullable|string',
            'status' => 'required|string|in:active,inactive',
        ]);

        $validated['user_id'] = $request->user()->id;
        $validated['branch_id'] = $request->user()->branch_id;

        $driver = Driver::create($validated);
        return response()->json($driver->load(['firm', 'user', 'branch']), 201);
    }

    public function updateDriver(Request $request, Driver $driver)
    {
        $this->checkOwnership($driver, $request, 'driver');

        $validated = $request->validate([
            'firm_id' => 'nullable|exists:firms,id',
            'name' => 'required|string|max:255',
            'phone' => 'required|string|max:20',
            'email' => 'nullable|email|max:255',
            'license_number' => 'nullable|string|max:50',
            'license_expiry' => 'nullable|date',
            'address' => 'nullable|string',
            'status' => 'required|string|in:active,inactive',
        ]);

        $driver->update($validated);
        return response()->json($driver->load(['firm', 'user', 'branch']));
    }

    public function destroyDriver(Request $request, Driver $driver)
    {
        $this->checkOwnership($driver, $request, 'driver');
        $driver->delete();
        return response()->json(['message' => 'Driver deleted successfully']);
    }

    // ==========================================
    // CLIENT CRUD
    // ==========================================
    public function getClients(Request $request)
    {
        $query = Client::with(['user:id,name,username', 'branch:id,name,code']);
        $this->applyScoping($query, $request);
        return response()->json($query->orderBy('name')->get());
    }

    public function storeClient(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'phone' => 'required|string|max:20',
            'email' => 'nullable|email|max:255',
            'address' => 'nullable|string',
            'company_name' => 'nullable|string|max:255',
            'gst_number' => 'nullable|string|max:30',
            'department' => 'nullable|string|max:255',
        ]);

        $validated['user_id'] = $request->user()->id;
        $validated['branch_id'] = $request->user()->branch_id;

        $client = Client::create($validated);
        return response()->json($client->load(['user', 'branch']), 201);
    }

    public function updateClient(Request $request, Client $client)
    {
        $this->checkOwnership($client, $request, 'client');

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'phone' => 'required|string|max:20',
            'email' => 'nullable|email|max:255',
            'address' => 'nullable|string',
            'company_name' => 'nullable|string|max:255',
            'gst_number' => 'nullable|string|max:30',
            'department' => 'nullable|string|max:255',
        ]);

        $client->update($validated);
        return response()->json($client->load(['user', 'branch']));
    }

    public function destroyClient(Request $request, Client $client)
    {
        $this->checkOwnership($client, $request, 'client');
        $client->delete();
        return response()->json(['message' => 'Client deleted successfully']);
    }

    // ==========================================
    // VEHICLE CRUD
    // ==========================================
    public function getVehicles(Request $request)
    {
        $query = Vehicle::with(['user:id,name,username', 'branch:id,name,code']);
        $this->applyScoping($query, $request);
        return response()->json($query->orderBy('vehicle_number')->get());
    }

    public function storeVehicle(Request $request)
    {
        $validated = $request->validate([
            'vehicle_number' => 'required|string|unique:vehicles,vehicle_number|max:30',
            'model' => 'required|string|max:255',
            'brand' => 'nullable|string|max:255',
            'type' => 'required|string|max:100',
            'capacity' => 'nullable|integer',
            'status' => 'required|string|in:active,inactive,maintenance',
            'rc_expiry' => 'nullable|date',
            'insurance_expiry' => 'nullable|date',
            'puc_expiry' => 'nullable|date',
        ]);

        $validated['user_id'] = $request->user()->id;
        $validated['branch_id'] = $request->user()->branch_id;

        $vehicle = Vehicle::create($validated);
        return response()->json($vehicle->load(['user', 'branch']), 201);
    }

    public function updateVehicle(Request $request, Vehicle $vehicle)
    {
        $this->checkOwnership($vehicle, $request, 'vehicle');

        $validated = $request->validate([
            'vehicle_number' => 'required|string|max:30|unique:vehicles,vehicle_number,' . $vehicle->id,
            'model' => 'required|string|max:255',
            'brand' => 'nullable|string|max:255',
            'type' => 'required|string|max:100',
            'capacity' => 'nullable|integer',
            'status' => 'required|string|in:active,inactive,maintenance',
            'rc_expiry' => 'nullable|date',
            'insurance_expiry' => 'nullable|date',
            'puc_expiry' => 'nullable|date',
        ]);

        $vehicle->update($validated);
        return response()->json($vehicle->load(['user', 'branch']));
    }

    public function destroyVehicle(Request $request, Vehicle $vehicle)
    {
        $this->checkOwnership($vehicle, $request, 'vehicle');
        $vehicle->delete();
        return response()->json(['message' => 'Vehicle deleted successfully']);
    }

    // ==========================================
    // EVENT CRUD
    // ==========================================
    public function getEvents(Request $request)
    {
        $query = Event::with(['user:id,name,username', 'branch:id,name,code']);
        $this->applyScoping($query, $request);
        return response()->json($query->orderBy('start_date', 'desc')->get());
    }

    public function storeEvent(Request $request)
    {
        $validated = $request->validate([
            'title' => 'required|string|max:255',
            'description' => 'nullable|string',
            'venue' => 'nullable|string|max:255',
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date',
            'budget' => 'nullable|numeric',
            'remarks' => 'nullable|string',
        ]);

        $validated['user_id'] = $request->user()->id;
        $validated['branch_id'] = $request->user()->branch_id;

        $event = Event::create($validated);
        return response()->json($event->load(['user', 'branch']), 201);
    }

    public function updateEvent(Request $request, Event $event)
    {
        $this->checkOwnership($event, $request, 'event');

        $validated = $request->validate([
            'title' => 'required|string|max:255',
            'description' => 'nullable|string',
            'venue' => 'nullable|string|max:255',
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date',
            'budget' => 'nullable|numeric',
            'remarks' => 'nullable|string',
        ]);

        $event->update($validated);
        return response()->json($event->load(['user', 'branch']));
    }

    public function destroyEvent(Request $request, Event $event)
    {
        $this->checkOwnership($event, $request, 'event');
        $event->delete();
        return response()->json(['message' => 'Event deleted successfully']);
    }

    // ==========================================
    // BOOKING TYPE CRUD
    // ==========================================
    public function getBookingTypes()
    {
        return response()->json(BookingType::with(['vehicleTypeRates', 'vehicleRates.vehicle'])->orderBy('name')->get());
    }

    /**
     * Persist per-vehicle-type rates configured on a BookingType.
     *
     * @param  array<int, array<string, mixed>>|null  $vehicleTypeRates
     */
    protected function syncBookingTypeVehicleTypeRates(BookingType $bookingType, ?array $vehicleTypeRates): void
    {
        if ($vehicleTypeRates === null) {
            return;
        }

        $bookingType->vehicleTypeRates()->delete();

        foreach ($vehicleTypeRates as $row) {
            if (!is_array($row) || empty($row['vehicle_type'])) {
                continue;
            }
            $hasAnyRate = ($row['base_price'] ?? '') !== ''
                || ($row['min_km_per_day'] ?? '') !== ''
                || ($row['rate_per_km'] ?? '') !== ''
                || ($row['night_charge'] ?? '') !== '';

            if (!$hasAnyRate) {
                continue;
            }

            BookingTypeVehicleTypeRate::create([
                'booking_type_id' => $bookingType->id,
                'vehicle_type' => trim((string) $row['vehicle_type']),
                'base_price' => round(max(0.0, (float) (($row['base_price'] ?? '') !== '' ? $row['base_price'] : $bookingType->base_price)), 2),
                'min_km_per_day' => (int) (($row['min_km_per_day'] ?? '') !== '' ? $row['min_km_per_day'] : $bookingType->min_km_per_day),
                'rate_per_km' => round(max(0.0, (float) (($row['rate_per_km'] ?? '') !== '' ? $row['rate_per_km'] : $bookingType->rate_per_km)), 2),
                'night_charge' => round(max(0.0, (float) (($row['night_charge'] ?? '') !== '' ? $row['night_charge'] : $bookingType->night_charge)), 2),
            ]);
        }
    }

    /**
     * Persist per-vehicle rates configured on a BookingType.
     *
     * @param  array<int, array<string, mixed>>|null  $vehicleRates
     */
    protected function syncBookingTypeVehicleRates(BookingType $bookingType, ?array $vehicleRates): void
    {
        if ($vehicleRates === null) {
            return;
        }

        $bookingType->vehicleRates()->delete();

        foreach ($vehicleRates as $row) {
            if (!is_array($row) || empty($row['vehicle_id'])) {
                continue;
            }
            $hasAnyRate = ($row['base_price'] ?? '') !== ''
                || ($row['min_km_per_day'] ?? '') !== ''
                || ($row['rate_per_km'] ?? '') !== ''
                || ($row['night_charge'] ?? '') !== '';

            if (!$hasAnyRate) {
                continue;
            }

            BookingTypeVehicleRate::create([
                'booking_type_id' => $bookingType->id,
                'vehicle_id' => (int) $row['vehicle_id'],
                'base_price' => round(max(0.0, (float) (($row['base_price'] ?? '') !== '' ? $row['base_price'] : $bookingType->base_price)), 2),
                'min_km_per_day' => (int) (($row['min_km_per_day'] ?? '') !== '' ? $row['min_km_per_day'] : $bookingType->min_km_per_day),
                'rate_per_km' => round(max(0.0, (float) (($row['rate_per_km'] ?? '') !== '' ? $row['rate_per_km'] : $bookingType->rate_per_km)), 2),
                'night_charge' => round(max(0.0, (float) (($row['night_charge'] ?? '') !== '' ? $row['night_charge'] : $bookingType->night_charge)), 2),
            ]);
        }
    }

    public function storeBookingType(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'min_km_per_day' => 'required|integer|min:0',
            'night_charge' => 'required|numeric|min:0',
            'rate_per_km' => 'required|numeric|min:0',
            'base_price' => 'required|numeric|min:0',
            'vehicle_rates' => 'nullable|array',
            'vehicle_rates.*.vehicle_id' => 'required|exists:vehicles,id',
            'vehicle_rates.*.base_price' => 'nullable|numeric|min:0',
            'vehicle_rates.*.min_km_per_day' => 'nullable|integer|min:0',
            'vehicle_rates.*.rate_per_km' => 'nullable|numeric|min:0',
            'vehicle_rates.*.night_charge' => 'nullable|numeric|min:0',
            'vehicle_type_rates' => 'nullable|array',
            'vehicle_type_rates.*.vehicle_type' => 'required|string|max:100',
            'vehicle_type_rates.*.base_price' => 'nullable|numeric|min:0',
            'vehicle_type_rates.*.min_km_per_day' => 'nullable|integer|min:0',
            'vehicle_type_rates.*.rate_per_km' => 'nullable|numeric|min:0',
            'vehicle_type_rates.*.night_charge' => 'nullable|numeric|min:0',
        ]);

        $vehicleRates = $validated['vehicle_rates'] ?? null;
        $vehicleTypeRates = $validated['vehicle_type_rates'] ?? null;
        unset($validated['vehicle_rates'], $validated['vehicle_type_rates']);

        $bookingType = BookingType::create($validated);
        $this->syncBookingTypeVehicleRates($bookingType, $vehicleRates);
        $this->syncBookingTypeVehicleTypeRates($bookingType, $vehicleTypeRates);

        return response()->json($bookingType->load(['vehicleTypeRates', 'vehicleRates.vehicle']), 201);
    }

    public function updateBookingType(Request $request, BookingType $bookingType)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'min_km_per_day' => 'required|integer|min:0',
            'night_charge' => 'required|numeric|min:0',
            'rate_per_km' => 'required|numeric|min:0',
            'base_price' => 'required|numeric|min:0',
            'vehicle_rates' => 'nullable|array',
            'vehicle_rates.*.vehicle_id' => 'required|exists:vehicles,id',
            'vehicle_rates.*.base_price' => 'nullable|numeric|min:0',
            'vehicle_rates.*.min_km_per_day' => 'nullable|integer|min:0',
            'vehicle_rates.*.rate_per_km' => 'nullable|numeric|min:0',
            'vehicle_rates.*.night_charge' => 'nullable|numeric|min:0',
            'vehicle_type_rates' => 'nullable|array',
            'vehicle_type_rates.*.vehicle_type' => 'required|string|max:100',
            'vehicle_type_rates.*.base_price' => 'nullable|numeric|min:0',
            'vehicle_type_rates.*.min_km_per_day' => 'nullable|integer|min:0',
            'vehicle_type_rates.*.rate_per_km' => 'nullable|numeric|min:0',
            'vehicle_type_rates.*.night_charge' => 'nullable|numeric|min:0',
        ]);

        $vehicleRates = array_key_exists('vehicle_rates', $validated) ? $validated['vehicle_rates'] : null;
        $vehicleTypeRates = array_key_exists('vehicle_type_rates', $validated) ? $validated['vehicle_type_rates'] : null;
        unset($validated['vehicle_rates'], $validated['vehicle_type_rates']);

        $bookingType->update($validated);
        $this->syncBookingTypeVehicleRates($bookingType, $vehicleRates);
        $this->syncBookingTypeVehicleTypeRates($bookingType, $vehicleTypeRates);

        return response()->json($bookingType->load(['vehicleTypeRates', 'vehicleRates.vehicle']));
    }

    public function destroyBookingType(BookingType $bookingType)
    {
        $bookingType->delete();
        return response()->json(['message' => 'Booking type deleted successfully']);
    }

    // ==========================================
    // LEADS & FOLLOWUPS & QUOTATIONS
    // ==========================================
    protected function leadsQueryForUser(Request $request)
    {
        $query = Lead::with(['followups', 'quotations', 'user:id,name,username', 'branch:id,name,code']);
        $user = $request->user();

        if ($user && $user->isManager()) {
            $query->where(function ($q) use ($user) {
                $q->where('user_id', $user->id)
                    ->orWhere(function ($sub) {
                        $sub->whereNull('user_id')->whereNotNull('external_enquiry_id');
                    });
            });
        } elseif ($user && $user->isSuperAdmin()) {
            if ($request->has('manager_id') && !empty($request->manager_id)) {
                $query->where('user_id', $request->manager_id);
            }
            if ($request->has('branch_id') && !empty($request->branch_id)) {
                $query->where('branch_id', $request->branch_id);
            }
        }

        return $query->orderBy('created_at', 'desc')->orderBy('id', 'desc');
    }

    public function getLeads(Request $request)
    {
        app(EnquirySyncService::class)->syncBookingEnquiries();
        return response()->json($this->leadsQueryForUser($request)->get());
    }

    public function syncBookingEnquiries(Request $request)
    {
        $result = app(EnquirySyncService::class)->syncBookingEnquiries();
        $leads = $this->leadsQueryForUser($request)->get();

        return response()->json([
            'synced' => $result['synced'],
            'error' => $result['error'],
            'leads' => $leads,
        ]);
    }

    public function storeLead(Request $request)
    {
        $validated = $request->validate([
            'client_name' => 'required|string|max:255',
            'phone' => 'required|string|max:20',
            'email' => 'nullable|email|max:255',
            'source' => 'nullable|string|max:100',
            'requirements' => 'nullable|string',
            'status' => 'required|string|in:New,Contacted,Quoted,Converted,Lost',
        ]);

        $validated['user_id'] = $request->user()->id;
        $validated['branch_id'] = $request->user()->branch_id;

        $lead = Lead::create($validated);
        return response()->json($lead->load(['followups', 'quotations', 'user', 'branch']), 201);
    }

    public function updateLead(Request $request, Lead $lead)
    {
        $this->checkOwnership($lead, $request, 'lead');

        $validated = $request->validate([
            'client_name' => 'required|string|max:255',
            'phone' => 'required|string|max:20',
            'email' => 'nullable|email|max:255',
            'source' => 'nullable|string|max:100',
            'requirements' => 'nullable|string',
            'status' => 'required|string|in:New,Contacted,Quoted,Converted,Lost',
        ]);

        $lead->update($validated);
        return response()->json($lead->load(['followups', 'quotations', 'user', 'branch']));
    }

    public function destroyLead(Request $request, Lead $lead)
    {
        $this->checkOwnership($lead, $request, 'lead');
        $lead->delete();
        return response()->json(['message' => 'Lead deleted successfully']);
    }

    // Followups
    public function storeFollowup(Request $request)
    {
        $lead = Lead::findOrFail($request->input('lead_id'));
        $this->checkOwnership($lead, $request, 'lead');

        $validated = $request->validate([
            'lead_id' => 'required|exists:leads,id',
            'date_time' => 'required|date',
            'remarks' => 'required|string',
            'next_followup_date' => 'nullable|date',
            'status' => 'required|string|in:Pending,Completed',
        ]);

        $followup = Followup::create($validated);
        return response()->json($followup, 201);
    }

    public function updateFollowup(Request $request, Followup $followup)
    {
        $this->checkOwnership($followup->lead, $request, 'lead');

        $validated = $request->validate([
            'date_time' => 'required|date',
            'remarks' => 'required|string',
            'next_followup_date' => 'nullable|date',
            'status' => 'required|string|in:Pending,Completed',
        ]);

        $followup->update($validated);
        return response()->json($followup);
    }

    public function destroyFollowup(Request $request, Followup $followup)
    {
        $this->checkOwnership($followup->lead, $request, 'lead');
        $followup->delete();
        return response()->json(['message' => 'Followup deleted successfully']);
    }

    // Quotations
    public function getQuotations(Request $request)
    {
        $query = Quotation::with(['lead', 'bookingType.vehicleTypeRates', 'bookingType.vehicleRates', 'vehicles.vehicle', 'user:id,name,username', 'branch:id,name,code']);
        $this->applyScoping($query, $request);
        return response()->json($query->orderBy('date', 'desc')->get());
    }

    /**
     * Shared validation rules for multi-vehicle selections on quotations and bookings.
     *
     * @return array<string, string>
     */
    protected function vehicleRowValidationRules(bool $isBooking = false): array
    {
        $rules = [
            'vehicles' => 'nullable|array',
            'vehicles.*.vehicle_id' => 'nullable|exists:vehicles,id',
            'vehicles.*.vehicle_type' => 'nullable|string|max:100',
            'vehicles.*.vehicle_label' => 'nullable|string|max:255',
            'vehicles.*.quantity' => 'nullable|integer|min:1',
            'vehicles.*.use_same_schedule' => 'nullable|boolean',
            'vehicles.*.from_date_time' => 'nullable|date',
            'vehicles.*.to_date_time' => 'nullable|date',
            'vehicles.*.base_price' => 'nullable|numeric|min:0',
            'vehicles.*.min_km_per_day' => 'nullable|integer|min:0',
            'vehicles.*.rate_per_km' => 'nullable|numeric|min:0',
            'vehicles.*.night_charge' => 'nullable|numeric|min:0',
            'vehicles.*.driver_allowance' => 'nullable|boolean',
            'vehicles.*.night_allowance_amount' => 'nullable|numeric|min:0',
        ];

        if ($isBooking) {
            $rules['vehicles.*.driver_id'] = 'nullable|exists:drivers,id';
            $rules['vehicles.*.start_km'] = 'nullable|integer';
            $rules['vehicles.*.end_km'] = 'nullable|integer';
        } else {
            $rules['vehicles.*.estimated_km'] = 'nullable|integer|min:0';
        }

        return $rules;
    }

    /**
     * Sync multi-vehicle rows on a Quotation or Booking model.
     *
     * @param  Quotation|Booking  $model
     * @param  array<int, array<string, mixed>>|null  $vehicles
     */
    protected function syncModelVehicles($model, ?array $vehicles, bool $isBooking = false): void
    {
        if ($vehicles === null) {
            return;
        }

        $model->vehicles()->delete();

        foreach ($vehicles as $row) {
            if (!is_array($row)) {
                continue;
            }

            $label = trim((string) ($row['vehicle_label'] ?? ''));
            $vehicleType = trim((string) ($row['vehicle_type'] ?? ''));
            $vehicleId = !empty($row['vehicle_id']) ? (int) $row['vehicle_id'] : null;
            if (!$vehicleId && $label === '' && $vehicleType === '') {
                continue;
            }

            $useSame = array_key_exists('use_same_schedule', $row) ? (bool) $row['use_same_schedule'] : true;
            $fromDt = $useSame ? $model->from_date_time : ($row['from_date_time'] ?? $model->from_date_time);
            $toDt = $useSame ? $model->to_date_time : ($row['to_date_time'] ?? $model->to_date_time);

            $payload = [
                'vehicle_id' => $vehicleId,
                'vehicle_type' => $vehicleType !== '' ? $vehicleType : null,
                'vehicle_label' => $label !== '' ? $label : null,
                'quantity' => max(1, (int) ($row['quantity'] ?? 1)),
                'use_same_schedule' => $useSame,
                'from_date_time' => $fromDt,
                'to_date_time' => $toDt,
                'base_price' => round(max(0.0, (float) ($row['base_price'] ?? $model->base_price ?? 0)), 2),
                'min_km_per_day' => (int) ($row['min_km_per_day'] ?? $model->min_km_per_day ?? 0),
                'rate_per_km' => round(max(0.0, (float) ($row['rate_per_km'] ?? $model->rate_per_km ?? 0)), 2),
                'night_charge' => round(max(0.0, (float) ($row['night_charge'] ?? $model->night_charge ?? 0)), 2),
                'driver_allowance' => (bool) ($row['driver_allowance'] ?? false),
                'night_allowance_amount' => isset($row['night_allowance_amount']) && $row['night_allowance_amount'] !== ''
                    ? round(max(0.0, (float) $row['night_allowance_amount']), 2)
                    : null,
            ];

            if ($isBooking) {
                $payload['booking_id'] = $model->id;
                $payload['driver_id'] = !empty($row['driver_id']) ? (int) $row['driver_id'] : null;
                $payload['start_km'] = isset($row['start_km']) && $row['start_km'] !== '' ? (int) $row['start_km'] : null;
                $payload['end_km'] = isset($row['end_km']) && $row['end_km'] !== '' ? (int) $row['end_km'] : null;
                BookingVehicle::create($payload);
            } else {
                $payload['quotation_id'] = $model->id;
                $payload['estimated_km'] = isset($row['estimated_km']) && $row['estimated_km'] !== '' ? (int) $row['estimated_km'] : null;
                QuotationVehicle::create($payload);
            }
        }
    }

    /**
     * Shared validation rules for line-item rows on quotations and bookings.
     *
     * @return array<string, string>
     */
    protected function detailItemValidationRules(): array
    {
        return [
            'details.*.description' => 'nullable|string|max:500',
            'details.*.qty' => 'nullable|numeric|min:0',
            'details.*.rate' => 'nullable|numeric|min:0',
            'details.*.discount' => 'nullable|numeric|min:0',
            'details.*.row_key' => 'nullable|string|max:50',
            'details.*.has_gst' => 'nullable|boolean',
            'details.*.gst_percent' => 'nullable|numeric|min:0|max:100',
            'details.*.amount' => 'nullable|numeric|min:0',
        ];
    }

    /**
     * Return true when a line item represents a GST-exempt charge (toll, parking, border, or driver).
     *
     * @param  array<string, mixed>  $item
     */
    protected function isExemptLineItem(array $item): bool
    {
        $rowKey = (string) ($item['row_key'] ?? '');
        if ($rowKey === 'driver_allowance' || $rowKey === 'toll_tax' || $rowKey === 'border_tax'
            || str_starts_with($rowKey, 'veh_driver_')
            || str_starts_with($rowKey, 'parking') || str_starts_with($rowKey, 'border')) {
            return true;
        }

        $desc = strtolower((string) ($item['description'] ?? ''));
        return str_contains($desc, 'toll')
            || str_contains($desc, 'parking')
            || str_contains($desc, 'border')
            || str_contains($desc, 'driver');
    }

    /**
     * Validate and normalize quotation payload with booking type rates, discounts, and per-row GST computation.
     *
     * @return array<string, mixed>
     */
    protected function validateQuotationPayload(Request $request, ?Quotation $existing = null): array
    {
        $rules = array_merge([
            'booking_type_id' => 'nullable|exists:booking_types,id',
            'from_place' => 'nullable|string|max:255',
            'to_place' => 'nullable|string|max:255',
            'from_date_time' => 'nullable|date',
            'to_date_time' => 'nullable|date',
            'estimated_work' => 'nullable|string',
            'estimated_km' => 'nullable|integer|min:0',
            'estimated_toll_tax' => 'nullable|numeric|min:0',
            'estimated_border_tax' => 'nullable|numeric|min:0',
            'base_price' => 'nullable|numeric|min:0',
            'min_km_per_day' => 'nullable|integer|min:0',
            'rate_per_km' => 'nullable|numeric|min:0',
            'night_charge' => 'nullable|numeric|min:0',
            'driver_allowance' => 'nullable|boolean',
            'quotation_number' => 'required|string|unique:quotations,quotation_number' . ($existing ? ',' . $existing->id : ''),
            'date' => 'required|date',
            'total_amount' => 'required|numeric|min:0',
            'discount_amount' => 'nullable|numeric|min:0',
            'gst_enabled' => 'nullable|boolean',
            'gst_percent' => 'nullable|numeric|min:0|max:100',
            'details' => 'required|array',
            'status' => 'required|string|in:Draft,Sent,Accepted,Rejected',
        ], $this->detailItemValidationRules());

        $rules['lead_id'] = $existing ? 'sometimes|required|exists:leads,id' : 'required|exists:leads,id';

        $validated = $request->validate($rules);

        if (!empty($validated['booking_type_id'])) {
            $bt = BookingType::find($validated['booking_type_id']);
            if ($bt) {
                $validated['base_price'] = $validated['base_price'] ?? $bt->base_price;
                $validated['min_km_per_day'] = $validated['min_km_per_day'] ?? $bt->min_km_per_day;
                $validated['rate_per_km'] = $validated['rate_per_km'] ?? $bt->rate_per_km;
                $validated['night_charge'] = $validated['night_charge'] ?? $bt->night_charge;
            }
        }

        $validated['driver_allowance'] = (bool) ($validated['driver_allowance'] ?? false);
        $validated['estimated_toll_tax'] = round(max(0.0, (float) ($validated['estimated_toll_tax'] ?? 0)), 2);
        $validated['estimated_border_tax'] = round(max(0.0, (float) ($validated['estimated_border_tax'] ?? 0)), 2);
        $validated['discount_amount'] = round(max(0.0, (float) ($validated['discount_amount'] ?? 0)), 2);
        $validated['gst_enabled'] = array_key_exists('gst_enabled', $validated) && $validated['gst_enabled'] !== null
            ? (bool) $validated['gst_enabled']
            : true;
        $validated['gst_percent'] = array_key_exists('gst_percent', $validated) && $validated['gst_percent'] !== null
            ? round((float) $validated['gst_percent'], 2)
            : 5.0;

        $normalizedDetails = Quotation::normalizeDetails($validated['details']);
        $validated['details'] = $normalizedDetails;

        $tempQuotation = new Quotation($validated);
        if (!empty($validated['booking_type_id'])) {
            $tempQuotation->setRelation('bookingType', BookingType::find($validated['booking_type_id']));
        }
        $summary = $tempQuotation->taxSummary();

        if (count($normalizedDetails) > 0) {
            $validated['total_amount'] = $summary['grand_total'];
        } elseif ($summary['min_base_price'] > 0) {
            $validated['total_amount'] = round(max($summary['min_base_price'], (float) $validated['total_amount']), 2);
        }

        return $validated;
    }

    public function storeQuotation(Request $request)
    {
        $lead = Lead::findOrFail($request->input('lead_id'));
        $this->checkOwnership($lead, $request, 'lead');

        $validated = $this->validateQuotationPayload($request);
        $vehiclesPayload = $request->has('vehicles')
            ? $request->validate($this->vehicleRowValidationRules(false))['vehicles'] ?? []
            : null;

        $validated['user_id'] = $request->user()->id;
        $validated['branch_id'] = $request->user()->branch_id;

        $quotation = Quotation::create($validated);
        $this->syncModelVehicles($quotation, $vehiclesPayload, false);

        // Update Lead status automatically
        if ($lead && $lead->status == 'New') {
            $lead->update(['status' => 'Quoted']);
        }

        // Auto-send SMS to customer with public quotation URL
        try {
            app(SmsService::class)->sendQuotationSms($quotation);
        } catch (\Throwable $e) {
            Log::error("Failed to dispatch quotation SMS: " . $e->getMessage());
        }

        return response()->json($quotation->load(['lead', 'bookingType.vehicleTypeRates', 'bookingType.vehicleRates', 'vehicles.vehicle', 'user', 'branch']), 201);
    }

    public function updateQuotation(Request $request, Quotation $quotation)
    {
        $this->checkOwnership($quotation, $request, 'quotation');

        $validated = $this->validateQuotationPayload($request, $quotation);
        $vehiclesPayload = $request->has('vehicles')
            ? $request->validate($this->vehicleRowValidationRules(false))['vehicles'] ?? []
            : null;

        if (isset($validated['lead_id']) && (int) $validated['lead_id'] !== (int) $quotation->lead_id) {
            $newLead = Lead::findOrFail($validated['lead_id']);
            $this->checkOwnership($newLead, $request, 'lead');
        }

        $quotation->update($validated);
        $this->syncModelVehicles($quotation, $vehiclesPayload, false);

        if ($validated['status'] == 'Accepted') {
            $quotation->lead->update(['status' => 'Converted']);
        } elseif ($validated['status'] == 'Rejected') {
            $quotation->lead->update(['status' => 'Lost']);
        }

        return response()->json($quotation->load(['lead', 'bookingType.vehicleTypeRates', 'bookingType.vehicleRates', 'vehicles.vehicle', 'user', 'branch']));
    }

    public function destroyQuotation(Request $request, Quotation $quotation)
    {
        $this->checkOwnership($quotation, $request, 'quotation');
        $quotation->delete();
        return response()->json(['message' => 'Quotation deleted successfully']);
    }


    // ==========================================
    // BOOKINGS & BILLING & RECEIPTS
    // ==========================================
    public function getBookings(Request $request)
    {
        $query = Booking::with(['client', 'bookingType.vehicleTypeRates', 'bookingType.vehicleRates', 'vehicles.vehicle', 'vehicles.driver', 'vehicle', 'driver', 'firm', 'receipts', 'user:id,name,username', 'branch:id,name,code']);
        $this->applyScoping($query, $request);

        // Filter by month
        if ($request->has('month') && !empty($request->month)) {
            $month = Carbon::parse($request->month);
            $query->where(function ($q) use ($month) {
                $q->whereMonth('from_date_time', $month->month)
                    ->whereYear('from_date_time', $month->year);
            });
        }

        // Filter by department
        if ($request->has('department') && !empty($request->department)) {
            $query->where('department', 'like', '%' . $request->department . '%');
        }

        // Filter by client ID
        if ($request->has('client_id') && !empty($request->client_id)) {
            $query->where('client_id', $request->client_id);
        }

        return response()->json($query->orderBy('from_date_time', 'desc')->get());
    }

    public function storeBooking(Request $request)
    {
        $client_id = $request->input('client_id');

        // Check if "Add New Client" is requested on the fly
        if ($request->input('create_new_client') === true) {
            $clientVal = $request->validate([
                'new_client_name' => 'required|string|max:255',
                'new_client_phone' => 'required|string|max:20',
                'new_client_email' => 'nullable|email|max:255',
                'new_client_address' => 'nullable|string',
                'new_client_company' => 'nullable|string|max:255',
                'new_client_gst' => 'nullable|string|max:30',
                'new_client_department' => 'nullable|string|max:255',
            ]);

            $newClient = Client::create([
                'user_id' => $request->user()->id,
                'branch_id' => $request->user()->branch_id,
                'name' => $clientVal['new_client_name'],
                'phone' => $clientVal['new_client_phone'],
                'email' => $clientVal['new_client_email'],
                'address' => $clientVal['new_client_address'],
                'company_name' => $clientVal['new_client_company'],
                'gst_number' => $clientVal['new_client_gst'],
                'department' => $clientVal['new_client_department'],
            ]);
            $client_id = $newClient->id;
        }

        $validated = $request->validate(array_merge([
            'booking_type_id' => 'nullable|exists:booking_types,id',
            'base_price' => 'nullable|numeric|min:0',
            'min_km_per_day' => 'nullable|integer|min:0',
            'rate_per_km' => 'nullable|numeric|min:0',
            'night_charge' => 'nullable|numeric|min:0',
            'night_allowance_amount' => 'nullable|numeric|min:0',
            'firm_id' => 'nullable|exists:firms,id',
            'from_place' => 'required|string|max:255',
            'to_place' => 'required|string|max:255',
            'from_date_time' => 'required|date',
            'to_date_time' => 'required|date',
            'start_km' => 'nullable|integer',
            'end_km' => 'nullable|integer',
            'toll_charge' => 'nullable|numeric',
            'parking_charges' => 'nullable|array',
            'border_taxes' => 'nullable|array',
            'details' => 'nullable|array',
            'driver_allowance' => 'required|boolean',
            'base_discount' => 'nullable|numeric|min:0',
            'extra_km_discount' => 'nullable|numeric|min:0',
            'discount_amount' => 'nullable|numeric|min:0',
            'gst_enabled' => 'nullable|boolean',
            'gst_percent' => 'nullable|numeric|min:0|max:100',
            'remarks' => 'nullable|string',
            'department' => 'nullable|string|max:255',
            'status' => 'required|string|in:Pending,Active,Completed,Cancelled',
        ], $this->detailItemValidationRules()));

        if (!empty($validated['booking_type_id'])) {
            $bt = BookingType::find($validated['booking_type_id']);
            if ($bt) {
                $validated['base_price'] = $validated['base_price'] ?? $bt->base_price;
                $validated['min_km_per_day'] = $validated['min_km_per_day'] ?? $bt->min_km_per_day;
                $validated['rate_per_km'] = $validated['rate_per_km'] ?? $bt->rate_per_km;
                $validated['night_charge'] = $validated['night_charge'] ?? $bt->night_charge;
            }
        }

        $validated['client_id'] = $client_id;
        $validated['user_id'] = $request->user()->id;
        $validated['branch_id'] = $request->user()->branch_id;
        $validated['base_discount'] = round(max(0.0, (float) ($validated['base_discount'] ?? 0)), 2);
        $validated['extra_km_discount'] = round(max(0.0, (float) ($validated['extra_km_discount'] ?? 0)), 2);
        $validated['discount_amount'] = round(max(0.0, (float) ($validated['discount_amount'] ?? 0)), 2);
        $validated['night_allowance_amount'] = array_key_exists('night_allowance_amount', $validated) && $validated['night_allowance_amount'] !== null
            ? round(max(0.0, (float) $validated['night_allowance_amount']), 2)
            : null;
        if (array_key_exists('details', $validated)) {
            $validated['details'] = is_array($validated['details']) && count($validated['details']) > 0
                ? Quotation::normalizeDetails($validated['details'])
                : null;
        }
        $validated['gst_enabled'] = array_key_exists('gst_enabled', $validated) && $validated['gst_enabled'] !== null
            ? (bool) $validated['gst_enabled']
            : true;
        $validated['gst_percent'] = array_key_exists('gst_percent', $validated) && $validated['gst_percent'] !== null
            ? round((float) $validated['gst_percent'], 2)
            : 5.0;

        // Auto-assign department if not explicitly given, but client has one
        if (empty($validated['department'])) {
            $client = Client::find($client_id);
            if ($client && !empty($client->department)) {
                $validated['department'] = $client->department;
            } elseif ($client && !empty($client->company_name)) {
                $validated['department'] = $client->company_name;
            }
        }

        // If completed and no invoice details, create a placeholder invoice
        if ($validated['status'] == 'Completed') {
            $validated['invoice_number'] = 'INV-' . time() . '-' . random_int(1000, 9999);
            $validated['invoice_date'] = Carbon::today()->toDateString();
        }

        $booking = Booking::create($validated);
        if ($request->has('vehicles')) {
            $vehiclesPayload = $request->validate($this->vehicleRowValidationRules(true))['vehicles'] ?? [];
            $this->syncModelVehicles($booking, $vehiclesPayload, true);
        }

        // Auto-send Booking Confirmation SMS with public link
        try {
            app(SmsService::class)->sendBookingConfirmationSms($booking->load('client'));
        } catch (\Throwable $e) {
            Log::error("Failed to auto-send booking confirmation SMS: " . $e->getMessage());
        }

        return response()->json($booking->load(['client', 'bookingType.vehicleTypeRates', 'bookingType.vehicleRates', 'vehicles.vehicle', 'vehicles.driver', 'vehicle', 'driver', 'firm', 'receipts', 'user', 'branch']), 201);
    }

    public function updateBooking(Request $request, Booking $booking)
    {
        $this->checkOwnership($booking, $request, 'booking');

        $validated = $request->validate(array_merge([
            'client_id' => 'required|exists:clients,id',
            'booking_type_id' => 'nullable|exists:booking_types,id',
            'base_price' => 'nullable|numeric|min:0',
            'min_km_per_day' => 'nullable|integer|min:0',
            'rate_per_km' => 'nullable|numeric|min:0',
            'night_charge' => 'nullable|numeric|min:0',
            'night_allowance_amount' => 'nullable|numeric|min:0',
            'firm_id' => 'nullable|exists:firms,id',
            'from_place' => 'required|string|max:255',
            'to_place' => 'required|string|max:255',
            'from_date_time' => 'required|date',
            'to_date_time' => 'required|date',
            'start_km' => 'nullable|integer',
            'end_km' => 'nullable|integer',
            'toll_charge' => 'nullable|numeric',
            'parking_charges' => 'nullable|array',
            'border_taxes' => 'nullable|array',
            'details' => 'nullable|array',
            'driver_allowance' => 'required|boolean',
            'base_discount' => 'nullable|numeric|min:0',
            'extra_km_discount' => 'nullable|numeric|min:0',
            'discount_amount' => 'nullable|numeric|min:0',
            'gst_enabled' => 'nullable|boolean',
            'gst_percent' => 'nullable|numeric|min:0|max:100',
            'remarks' => 'nullable|string',
            'department' => 'nullable|string|max:255',
            'status' => 'required|string|in:Pending,Active,Completed,Cancelled',
            'driver_id' => 'nullable|exists:drivers,id',
            'vehicle_id' => 'nullable|exists:vehicles,id',
            'invoice_number' => 'nullable|string',
            'invoice_date' => 'nullable|date',
        ], $this->detailItemValidationRules()));

        $oldStatus = $booking->status;
        $oldDriverId = $booking->driver_id;

        // If status changing to Completed and no invoice exists, generate one
        if ($validated['status'] == 'Completed' && empty($booking->invoice_number) && empty($validated['invoice_number'])) {
            $validated['invoice_number'] = 'INV-' . time() . '-' . random_int(1000, 9999);
            $validated['invoice_date'] = Carbon::today()->toDateString();
        }

        foreach (['base_price', 'min_km_per_day', 'rate_per_km', 'night_charge', 'base_discount', 'extra_km_discount', 'discount_amount', 'gst_enabled', 'gst_percent'] as $optionalField) {
            if (!array_key_exists($optionalField, $validated) || $validated[$optionalField] === null) {
                unset($validated[$optionalField]);
            } elseif ($optionalField === 'gst_enabled') {
                $validated[$optionalField] = (bool) $validated[$optionalField];
            } elseif ($optionalField === 'min_km_per_day') {
                $validated[$optionalField] = (int) $validated[$optionalField];
            } else {
                $validated[$optionalField] = round((float) $validated[$optionalField], 2);
            }
        }

        if (array_key_exists('night_allowance_amount', $validated)) {
            $validated['night_allowance_amount'] = $validated['night_allowance_amount'] !== null
                ? round(max(0.0, (float) $validated['night_allowance_amount']), 2)
                : null;
        }
        if (array_key_exists('details', $validated)) {
            $validated['details'] = is_array($validated['details']) && count($validated['details']) > 0
                ? Quotation::normalizeDetails($validated['details'])
                : null;
        }

        $booking->update($validated);
        if ($request->has('vehicles')) {
            $vehiclesPayload = $request->validate($this->vehicleRowValidationRules(true))['vehicles'] ?? [];
            $this->syncModelVehicles($booking, $vehiclesPayload, true);
        }

        // SMS Triggers on status & driver updates:
        // 1. Booking Completed
        if ($validated['status'] === 'Completed' && $oldStatus !== 'Completed') {
            try {
                app(SmsService::class)->sendBookingCompletedSms($booking->load('client'));
            } catch (\Throwable $e) {
                Log::error("Failed to dispatch booking complete SMS: " . $e->getMessage());
            }
        }
        // 2. Booking Confirmed / Active
        elseif ($validated['status'] === 'Active' && $oldStatus !== 'Active') {
            try {
                app(SmsService::class)->sendBookingConfirmationSms($booking->load('client'));
            } catch (\Throwable $e) {
                Log::error("Failed to dispatch booking confirmation SMS: " . $e->getMessage());
            }
        }

        // 3. Driver Allocated or Changed in updateBooking
        if (!empty($validated['driver_id']) && $validated['driver_id'] != $oldDriverId) {
            try {
                app(SmsService::class)->sendDriverAllocatedSms($booking->load(['client', 'driver', 'vehicle']));
            } catch (\Throwable $e) {
                Log::error("Failed to dispatch driver allocated SMS: " . $e->getMessage());
            }
        }

        return response()->json($booking->load(['client', 'bookingType.vehicleTypeRates', 'bookingType.vehicleRates', 'vehicles.vehicle', 'vehicles.driver', 'vehicle', 'driver', 'firm', 'receipts', 'user', 'branch']));
    }

    public function destroyBooking(Request $request, Booking $booking)
    {
        $this->checkOwnership($booking, $request, 'booking');
        $booking->delete();
        return response()->json(['message' => 'Booking deleted successfully']);
    }

    /**
     * Toggle or update GST and discount configuration directly from the booking bill view.
     */
    public function updateBookingGst(Request $request, Booking $booking)
    {
        $this->checkOwnership($booking, $request, 'booking');

        $validated = $request->validate([
            'gst_enabled' => 'required|boolean',
            'gst_percent' => 'nullable|numeric|min:0|max:100',
            'discount_amount' => 'nullable|numeric|min:0',
            'base_discount' => 'nullable|numeric|min:0',
            'extra_km_discount' => 'nullable|numeric|min:0',
        ]);

        $gstEnabled = (bool) $validated['gst_enabled'];
        $gstPercent = array_key_exists('gst_percent', $validated) && $validated['gst_percent'] !== null
            ? round((float) $validated['gst_percent'], 2)
            : (float) ($booking->gst_percent > 0 ? $booking->gst_percent : 5.0);

        $updates = [
            'gst_enabled' => $gstEnabled,
            'gst_percent' => $gstPercent,
        ];

        foreach (['discount_amount', 'base_discount', 'extra_km_discount'] as $discountField) {
            if (array_key_exists($discountField, $validated) && $validated[$discountField] !== null) {
                $updates[$discountField] = round(max(0.0, (float) $validated[$discountField]), 2);
            }
        }

        if (is_array($booking->details) && count($booking->details) > 0) {
            $updatedDetails = collect($booking->details)->map(function ($item) use ($gstEnabled, $gstPercent, $updates) {
                if (!is_array($item)) {
                    return $item;
                }
                if (($item['row_key'] ?? null) === 'base_package' && array_key_exists('base_discount', $updates)) {
                    $item['discount'] = $updates['base_discount'];
                }
                if (($item['row_key'] ?? null) === 'extra_km' && array_key_exists('extra_km_discount', $updates)) {
                    $item['discount'] = $updates['extra_km_discount'];
                }
                if (!$this->isExemptLineItem($item)) {
                    $item['has_gst'] = $gstEnabled && $gstPercent > 0;
                    $item['gst_percent'] = $gstEnabled ? $gstPercent : 0.0;
                }
                return $item;
            })->all();
            $updates['details'] = Quotation::normalizeDetails($updatedDetails);
        }

        $booking->update($updates);

        return response()->json($booking->load(['client', 'bookingType.vehicleTypeRates', 'bookingType.vehicleRates', 'vehicles.vehicle', 'vehicles.driver', 'vehicle', 'driver', 'firm', 'receipts', 'user', 'branch']));
    }

    // Driver/Vehicle Allocation
    public function allocateDriver(Request $request, Booking $booking)
    {
        $this->checkOwnership($booking, $request, 'booking');

        $validated = $request->validate([
            'driver_id' => 'nullable|exists:drivers,id',
            'vehicle_id' => 'nullable|exists:vehicles,id',
            'status' => 'required|string|in:Pending,Active,Completed,Cancelled',
        ]);

        $oldDriverId = $booking->driver_id;

        $booking->update($validated);
        if ($request->has('vehicles')) {
            $vehiclesPayload = $request->validate($this->vehicleRowValidationRules(true))['vehicles'] ?? [];
            $this->syncModelVehicles($booking, $vehiclesPayload, true);
        }

        // Auto-send Driver Allocated SMS with public link
        if (!empty($validated['driver_id']) && $validated['driver_id'] != $oldDriverId) {
            try {
                app(SmsService::class)->sendDriverAllocatedSms($booking->load(['client', 'driver', 'vehicle']));
            } catch (\Throwable $e) {
                Log::error("Failed to dispatch driver allocated SMS: " . $e->getMessage());
            }
        }

        return response()->json($booking->load(['client', 'bookingType', 'driver', 'vehicle', 'user', 'branch']));
    }

    // Receipts
    public function storeReceipt(Request $request)
    {
        $booking = Booking::findOrFail($request->input('booking_id'));
        $this->checkOwnership($booking, $request, 'booking');

        $validated = $request->validate([
            'booking_id' => 'required|exists:bookings,id',
            'receipt_number' => 'required|string|unique:receipts,receipt_number',
            'date' => 'required|date',
            'amount' => 'required|numeric|min:0.01',
            'payment_mode' => 'required|string|max:50',
            'transaction_id' => 'nullable|string|max:100',
            'remarks' => 'nullable|string',
        ]);

        $validated['user_id'] = $request->user()->id;

        $receipt = Receipt::create($validated);
        return response()->json($receipt, 201);
    }

    public function destroyReceipt(Request $request, Receipt $receipt)
    {
        $this->checkOwnership($receipt->booking, $request, 'booking');
        $receipt->delete();
        return response()->json(['message' => 'Receipt deleted successfully']);
    }

    // Departments
    public function getDepartments()
    {
        return response()->json(Department::orderBy('name')->get());
    }

    public function storeDepartment(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'description' => 'nullable|string'
        ]);

        $department = Department::create($validated);
        return response()->json($department, 201);
    }

    public function updateDepartment(Request $request, Department $department)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'description' => 'nullable|string'
        ]);

        $department->update($validated);
        return response()->json($department);
    }

    public function destroyDepartment(Department $department)
    {
        $department->delete();
        return response()->json(null, 204);
    }

    // Vehicle Types CRUD
    public function getVehicleTypes()
    {
        return response()->json(VehicleType::orderBy('name')->get());
    }

    public function storeVehicleType(Request $request)
    {
        $request->merge(['name' => trim((string) $request->input('name', ''))]);
        $validated = $request->validate([
            'name' => 'required|string|max:100|unique:vehicle_types,name',
            'description' => 'nullable|string|max:255',
            'default_capacity' => 'nullable|integer|min:1',
        ]);

        $vehicleType = VehicleType::create($validated);
        return response()->json($vehicleType, 201);
    }

    public function updateVehicleType(Request $request, VehicleType $vehicleType)
    {
        $request->merge(['name' => trim((string) $request->input('name', ''))]);
        $validated = $request->validate([
            'name' => 'required|string|max:100|unique:vehicle_types,name,' . $vehicleType->id,
            'description' => 'nullable|string|max:255',
            'default_capacity' => 'nullable|integer|min:1',
        ]);

        $oldName = $vehicleType->name;
        $newName = $validated['name'];

        DB::transaction(function () use ($vehicleType, $validated, $oldName, $newName) {
            $vehicleType->update($validated);

            if ($oldName !== $newName) {
                Vehicle::where('type', $oldName)->update(['type' => $newName]);
                BookingTypeVehicleTypeRate::where('vehicle_type', $oldName)->update(['vehicle_type' => $newName]);
                QuotationVehicle::where('vehicle_type', $oldName)->update(['vehicle_type' => $newName]);
                BookingVehicle::where('vehicle_type', $oldName)->update(['vehicle_type' => $newName]);
            }
        });

        return response()->json($vehicleType);
    }

    public function destroyVehicleType(VehicleType $vehicleType)
    {
        $vehicleType->delete();
        return response()->json(null, 204);
    }

    // ==========================================
    // SMS DISPATCH & AUDIT ENDPOINTS
    // ==========================================

    /**
     * Dispatch Quotation SMS manually with public link.
     */
    public function sendQuotationSms(Request $request, Quotation $quotation)
    {
        $this->checkOwnership($quotation, $request, 'quotation');
        $result = app(SmsService::class)->sendQuotationSms($quotation);
        return response()->json($result);
    }

    /**
     * Dispatch Booking SMS manually (confirmation, driver_allocated, completed).
     */
    public function sendBookingSms(Request $request, Booking $booking)
    {
        $this->checkOwnership($booking, $request, 'booking');
        $type = $request->input('type', 'confirmation');

        $smsService = app(SmsService::class);
        $result = match ($type) {
            'driver_allocated' => $smsService->sendDriverAllocatedSms($booking->load(['client', 'driver', 'vehicle'])),
            'completed' => $smsService->sendBookingCompletedSms($booking->load('client')),
            default => $smsService->sendBookingConfirmationSms($booking->load('client')),
        };

        return response()->json($result);
    }

    /**
     * Retrieve SMS delivery logs.
     */
    public function getSmsLogs(Request $request)
    {
        $query = SmsLog::with(['booking', 'quotation'])->orderBy('id', 'desc');

        if ($request->has('booking_id')) {
            $query->where('booking_id', $request->booking_id);
        }
        if ($request->has('quotation_id')) {
            $query->where('quotation_id', $request->quotation_id);
        }

        return response()->json($query->take(50)->get());
    }
}

