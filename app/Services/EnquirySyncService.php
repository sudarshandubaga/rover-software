<?php

namespace App\Services;

use App\Models\Lead;
use App\Models\Setting;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class EnquirySyncService
{
    public const SETTING_LAST_ENQUIRY_ID = 'booking_enquiries_last_id';

    /**
     * Fetch new enquiries from secondary DB table `booking_enquiries` and upsert them into leads.
     *
     * @return array{synced: int, error: ?string}
     */
    public function syncBookingEnquiries(): array
    {
        $dbName = config('database.connections.mysql2.database');
        $driver = config('database.connections.mysql2.driver');
        if (empty($driver) || empty($dbName)) {
            return ['synced' => 0, 'error' => null];
        }

        try {
            $lastSyncedId = (int) (Setting::get(self::SETTING_LAST_ENQUIRY_ID, 0) ?? 0);

            $enquiries = DB::connection('mysql2')
                ->table('booking_enquiries')
                ->where('id', '>', $lastSyncedId)
                ->orderBy('id')
                ->get();

            if ($enquiries->isEmpty()) {
                return ['synced' => 0, 'error' => null];
            }

            $ids = $enquiries->pluck('id')->map(fn ($id) => (int) $id)->all();
            $existingIds = Lead::whereIn('external_enquiry_id', $ids)
                ->pluck('external_enquiry_id')
                ->map(fn ($id) => (int) $id)
                ->flip()
                ->all();

            $syncedCount = 0;
            $maxSeenId = $lastSyncedId;

            foreach ($enquiries as $row) {
                $enquiryId = (int) $row->id;
                $maxSeenId = max($maxSeenId, $enquiryId);

                if (isset($existingIds[$enquiryId])) {
                    continue;
                }

                $payload = $this->mapEnquiryToLeadAttributes($row);

                $lead = new Lead();
                $lead->fill($payload);
                if (!empty($row->created_at)) {
                    $lead->created_at = $row->created_at;
                }
                if (!empty($row->updated_at)) {
                    $lead->updated_at = $row->updated_at;
                }
                $lead->save();

                $syncedCount++;
            }

            Setting::set(self::SETTING_LAST_ENQUIRY_ID, (string) $maxSeenId);

            return ['synced' => $syncedCount, 'error' => null];
        } catch (\Throwable $e) {
            Log::warning('Failed syncing booking_enquiries from mysql2: ' . $e->getMessage());
            return ['synced' => 0, 'error' => $e->getMessage()];
        }
    }

    /**
     * Map a `booking_enquiries` row into `Lead` fillable attributes.
     *
     * @param  object  $row
     * @return array<string, mixed>
     */
    protected function mapEnquiryToLeadAttributes(object $row): array
    {
        $sourceCity = trim((string) ($row->source_city ?? ''));
        $destCity = trim((string) ($row->destination_city ?? ''));
        $bookingType = trim((string) ($row->booking_type ?? ''));
        $vehicleType = trim((string) ($row->vehicle_type ?? ''));
        $travelDate = trim((string) ($row->travel_date ?? ''));
        $explicitName = trim((string) ($row->client_name ?? $row->name ?? ''));

        $route = ($sourceCity !== '' && $destCity !== '')
            ? "{$sourceCity} → {$destCity}"
            : ($sourceCity !== '' ? $sourceCity : $destCity);

        $clientName = $explicitName !== ''
            ? $explicitName
            : ('Enquiry #' . $row->id . ($route !== '' ? " ({$route})" : ''));

        $requirements = array_filter([
            $bookingType !== '' ? 'Booking Type: ' . ucfirst($bookingType) : null,
            $vehicleType !== '' ? "Vehicle: {$vehicleType}" : null,
            $route !== '' ? "Route: {$route}" : null,
            $travelDate !== '' ? "Travel Date: {$travelDate}" : null,
            "Enquiry #{$row->id}",
        ]);

        return [
            'user_id' => null,
            'branch_id' => null,
            'external_enquiry_id' => (int) $row->id,
            'client_name' => $clientName,
            'phone' => (string) ($row->contact_no ?? ''),
            'email' => $row->email ?? null,
            'source' => 'Website Enquiry',
            'requirements' => implode(' | ', $requirements),
            'status' => 'New',
        ];
    }
}

