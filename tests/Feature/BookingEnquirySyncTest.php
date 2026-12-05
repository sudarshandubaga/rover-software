<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Lead;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class BookingEnquirySyncTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;
    protected User $manager;
    protected string $sqliteSecondDbPath;

    protected function setUp(): void
    {
        parent::setUp();

        $branch = Branch::create([
            'name' => 'Jaipur Main',
            'code' => 'JPR-01',
            'status' => 'active',
        ]);

        $this->superAdmin = User::create([
            'name' => 'Super Admin',
            'username' => 'admin_sync',
            'email' => 'admin_sync@roverrajasthan.com',
            'password' => Hash::make('password'),
            'role' => 'super_admin',
            'branch_id' => $branch->id,
            'status' => 'active',
        ]);

        $this->manager = User::create([
            'name' => 'Branch Manager',
            'username' => 'mgr_sync',
            'email' => 'mgr_sync@roverrajasthan.com',
            'password' => Hash::make('password'),
            'role' => 'manager',
            'branch_id' => $branch->id,
            'status' => 'active',
        ]);

        $this->sqliteSecondDbPath = tempnam(sys_get_temp_dir(), 'kumawat_tours_test_');
        DB::purge('mysql2');
        Config::set('database.connections.mysql2', [
            'driver' => 'sqlite',
            'database' => $this->sqliteSecondDbPath,
            'prefix' => '',
            'foreign_key_constraints' => true,
        ]);

        Schema::connection('mysql2')->create('booking_enquiries', function (Blueprint $table) {
            $table->id();
            $table->string('booking_type');
            $table->string('source_city');
            $table->string('destination_city')->nullable();
            $table->date('travel_date');
            $table->string('contact_no');
            $table->string('vehicle_type');
            $table->timestamps();
        });
    }

    protected function tearDown(): void
    {
        DB::purge('mysql2');
        if (!empty($this->sqliteSecondDbPath) && file_exists($this->sqliteSecondDbPath)) {
            @unlink($this->sqliteSecondDbPath);
        }
        parent::tearDown();
    }

    public function test_second_db_config_exposes_mysql2_connection(): void
    {
        $connections = config('database.connections');
        $this->assertArrayHasKey('mysql2', $connections);
        $this->assertSame('', $connections['mysql2']['prefix']);
    }

    public function test_booking_enquiries_from_second_db_are_synced_and_listed_in_leads(): void
    {
        DB::connection('mysql2')->table('booking_enquiries')->insert([
            [
                'id' => 1,
                'booking_type' => 'local',
                'source_city' => 'Jodhpur',
                'destination_city' => null,
                'travel_date' => '2025-11-28',
                'contact_no' => '9636150842',
                'vehicle_type' => 'Urbania (12-17 Seater)',
                'created_at' => '2025-11-23 04:27:00',
                'updated_at' => '2025-11-23 04:27:00',
            ],
            [
                'id' => 2,
                'booking_type' => 'outstation',
                'source_city' => 'Jaipur',
                'destination_city' => 'Udaipur',
                'travel_date' => '2026-12-18',
                'contact_no' => '9829012345',
                'vehicle_type' => 'Innova Crysta',
                'created_at' => '2026-12-05 10:00:00',
                'updated_at' => '2026-12-05 10:00:00',
            ],
        ]);

        // Fetching leads auto-syncs and returns both enquiries
        $res = $this->actingAs($this->superAdmin, 'sanctum')->getJson('/api/leads');
        $res->assertStatus(200)->assertJsonCount(2);

        $firstLead = collect($res->json())->firstWhere('external_enquiry_id', 1);
        $this->assertNotNull($firstLead);
        $this->assertSame('Enquiry #1 (Jodhpur)', $firstLead['client_name']);
        $this->assertSame('9636150842', $firstLead['phone']);
        $this->assertSame('Website Enquiry', $firstLead['source']);
        $this->assertStringContainsString('Urbania (12-17 Seater)', $firstLead['requirements']);
        $this->assertStringContainsString('2025-11-28', $firstLead['requirements']);

        $secondLead = collect($res->json())->firstWhere('external_enquiry_id', 2);
        $this->assertNotNull($secondLead);
        $this->assertSame('Enquiry #2 (Jaipur → Udaipur)', $secondLead['client_name']);
        $this->assertSame('9829012345', $secondLead['phone']);

        // Calling sync endpoint again without new enquiries does not duplicate rows
        $syncAgain = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/leads/sync-enquiries');
        $syncAgain->assertStatus(200)
            ->assertJsonPath('synced', 0)
            ->assertJsonCount(2, 'leads');

        // Adding a new enquiry syncs only the new record
        DB::connection('mysql2')->table('booking_enquiries')->insert([
            'id' => 3,
            'booking_type' => 'oneway',
            'source_city' => 'Udaipur',
            'destination_city' => 'Mount Abu',
            'travel_date' => '2026-12-22',
            'contact_no' => '9414099887',
            'vehicle_type' => 'Swift Dzire',
            'created_at' => '2026-12-05 11:00:00',
            'updated_at' => '2026-12-05 11:00:00',
        ]);

        $syncNew = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/leads/sync-enquiries');
        $syncNew->assertStatus(200)
            ->assertJsonPath('synced', 1)
            ->assertJsonCount(3, 'leads');

        // Managers also see shared synced enquiries cleanly and can work on them
        $mgrRes = $this->actingAs($this->manager, 'sanctum')->getJson('/api/leads');
        $mgrRes->assertStatus(200)->assertJsonCount(3);

        // Deleting a synced lead does not re-import it on subsequent GET /api/leads
        Lead::where('external_enquiry_id', 1)->delete();
        $afterDelete = $this->actingAs($this->superAdmin, 'sanctum')->getJson('/api/leads');
        $afterDelete->assertStatus(200)->assertJsonCount(2);
    }

    public function test_leads_endpoint_handles_unreachable_second_db_gracefully(): void
    {
        DB::purge('mysql2');
        Config::set('database.connections.mysql2', [
            'driver' => 'sqlite',
            'database' => '/nonexistent/path/missing_enquiries.sqlite',
            'prefix' => '',
        ]);

        $res = $this->actingAs($this->superAdmin, 'sanctum')->getJson('/api/leads');
        $res->assertStatus(200)->assertJsonCount(0);

        $syncRes = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/leads/sync-enquiries');
        $syncRes->assertStatus(200)->assertJsonPath('synced', 0);
        $this->assertNotEmpty($syncRes->json('error'));
    }
}

