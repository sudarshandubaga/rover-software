<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Firm;
use App\Models\Lead;
use App\Models\Quotation;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class QuotationGstAndFirmSettingTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;
    protected Branch $branch;
    protected Lead $lead;

    protected function setUp(): void
    {
        parent::setUp();

        Http::fake([
            '*' => Http::response('ok', 200),
        ]);

        $this->branch = Branch::create([
            'name' => 'Jaipur Main',
            'code' => 'JPR-01',
            'city' => 'Jaipur',
            'address' => 'MI Road, Jaipur',
            'phone' => '+91 141 5550101',
            'status' => 'active',
        ]);

        $this->superAdmin = User::create([
            'name' => 'Admin User',
            'username' => 'admin_gst',
            'email' => 'admin_gst@roverrajasthan.com',
            'password' => Hash::make('password'),
            'role' => 'super_admin',
            'branch_id' => $this->branch->id,
            'status' => 'active',
        ]);

        $this->lead = Lead::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $this->branch->id,
            'client_name' => 'Aarav Singhania',
            'phone' => '+91 98290 11223',
            'email' => 'aarav@example.com',
            'status' => 'New',
        ]);
    }

    public function test_quotation_calculates_per_row_gst_and_supports_non_gst_rows(): void
    {
        $res = $this->actingAs($this->superAdmin, 'sanctum')->postJson('/api/quotations', [
            'lead_id' => $this->lead->id,
            'quotation_number' => 'QT-GST-101',
            'date' => '2026-12-05',
            'total_amount' => 0,
            'status' => 'Draft',
            'details' => [
                [
                    'description' => 'Innova Crysta Outstation (2 Days)',
                    'qty' => 2,
                    'rate' => 3000,
                    'has_gst' => true,
                    'gst_percent' => 5,
                ],
                [
                    'description' => 'Luxury Coach Transfer',
                    'qty' => 1,
                    'rate' => 5000,
                    'has_gst' => true,
                    'gst_percent' => 12,
                ],
                [
                    'description' => 'Toll Tax & State Border Tax',
                    'qty' => 1,
                    'rate' => 850,
                    'has_gst' => false,
                    'gst_percent' => 5,
                ],
                [
                    'description' => 'Driver Night Allowance',
                    'qty' => 2,
                    'rate' => 400,
                    'has_gst' => false,
                    'gst_percent' => 0,
                ],
            ],
        ]);

        $res->assertStatus(201);

        // Base subtotal: 6000 + 5000 + 850 + 800 = 12650
        // GST: (6000 * 5% = 300) + (5000 * 12% = 600) + 0 + 0 = 900
        // Grand total: 13550
        $res->assertJsonPath('subtotal_amount', 12650);
        $res->assertJsonPath('gst_amount', 900);
        $this->assertEquals(13550.00, (float) $res->json('total_amount'));

        $details = $res->json('details');
        $this->assertTrue($details[0]['has_gst']);
        $this->assertEquals(5, $details[0]['gst_percent']);
        $this->assertEquals(300, $details[0]['gst_amount']);
        $this->assertEquals(6300, $details[0]['amount']);

        $this->assertTrue($details[1]['has_gst']);
        $this->assertEquals(12, $details[1]['gst_percent']);
        $this->assertEquals(600, $details[1]['gst_amount']);
        $this->assertEquals(5600, $details[1]['amount']);

        $this->assertFalse($details[2]['has_gst']);
        $this->assertEquals(0, $details[2]['gst_percent']);
        $this->assertEquals(0, $details[2]['gst_amount']);
        $this->assertEquals(850, $details[2]['amount']);

        $this->assertFalse($details[3]['has_gst']);
        $this->assertEquals(0, $details[3]['gst_percent']);
        $this->assertEquals(800, $details[3]['amount']);

        // Verify public quotation page renders GST % column, No GST labels, and totals
        $quotation = Quotation::findOrFail($res->json('id'));
        $publicRes = $this->get('/q/' . $quotation->public_token);
        $publicRes->assertStatus(200);
        $publicRes->assertSee('GST (%)');
        $publicRes->assertSee('5%');
        $publicRes->assertSee('12%');
        $publicRes->assertSee('No GST');
        $publicRes->assertSee('12,650.00');
        $publicRes->assertSee('13,550.00');
    }

    public function test_quotation_header_is_dynamic_from_firm_setting(): void
    {
        // Create two firms so ordering by name vs id would differ without primary_firm_id
        Firm::create([
            'name' => 'Alpha Demo Travels',
            'address' => 'Alpha Street, Delhi',
            'phone' => '+91 11 00000000',
            'email' => 'alpha@example.com',
        ]);

        // Update Firm Setting via settings endpoint
        $firmRes = $this->actingAs($this->superAdmin, 'sanctum')->putJson('/api/settings/firm', [
            'name' => 'Zebra Desert Safaris Pvt Ltd',
            'address' => '42 Heritage Plaza, Johari Bazar, Jaipur - 302003',
            'phone' => '+91 98290 99887',
            'email' => 'quotes@zebradesert.in',
            'gst_number' => '08ZZZZZ9999Z1Z9',
            'pan_number' => 'ZZZZZ9999Z',
            'bank_name' => 'ICICI Bank',
            'bank_account_no' => '001122334455',
            'bank_ifsc' => 'ICIC0000001',
        ]);

        $firmRes->assertStatus(200);
        $firmRes->assertJsonPath('name', 'Zebra Desert Safaris Pvt Ltd');

        // Verify GET /api/settings/firm returns the updated Firm Setting
        $getFirm = $this->actingAs($this->superAdmin, 'sanctum')->getJson('/api/settings/firm');
        $getFirm->assertStatus(200)
            ->assertJsonPath('name', 'Zebra Desert Safaris Pvt Ltd')
            ->assertJsonPath('phone', '+91 98290 99887')
            ->assertJsonPath('email', 'quotes@zebradesert.in');

        $quotation = Quotation::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $this->branch->id,
            'lead_id' => $this->lead->id,
            'quotation_number' => 'QT-FIRM-202',
            'date' => '2026-12-05',
            'total_amount' => 5250,
            'details' => [
                ['description' => 'Jaipur Sightseeing', 'qty' => 1, 'rate' => 5000, 'has_gst' => true, 'gst_percent' => 5],
            ],
            'status' => 'Sent',
        ]);

        // Public view should render the dynamic Firm Setting details in the quotation header
        $publicPage = $this->get('/q/' . $quotation->public_token);
        $publicPage->assertStatus(200);
        $publicPage->assertSee('Zebra Desert Safaris Pvt Ltd');
        $publicPage->assertSee('42 Heritage Plaza, Johari Bazar, Jaipur - 302003');
        $publicPage->assertSee('+91 98290 99887');
        $publicPage->assertSee('quotes@zebradesert.in');
        $publicPage->assertSee('08ZZZZZ9999Z1Z9');
        $publicPage->assertSee('ZZZZZ9999Z');
        $publicPage->assertSee('ICICI Bank');

        // Public API should also return the same primary Firm
        $publicApi = $this->getJson('/api/public/quotations/' . $quotation->public_token);
        $publicApi->assertStatus(200)
            ->assertJsonPath('firm.name', 'Zebra Desert Safaris Pvt Ltd')
            ->assertJsonPath('firm.phone', '+91 98290 99887')
            ->assertJsonPath('firm.email', 'quotes@zebradesert.in');
    }

    public function test_legacy_quotation_items_without_gst_remain_compatible(): void
    {
        $quotation = Quotation::create([
            'user_id' => $this->superAdmin->id,
            'branch_id' => $this->branch->id,
            'lead_id' => $this->lead->id,
            'quotation_number' => 'QT-LEGACY-01',
            'date' => '2026-10-01',
            'total_amount' => 2700,
            'details' => [
                ['description' => 'Sedan Transfer', 'qty' => 1, 'rate' => 2200, 'amount' => 2200],
                ['description' => 'Toll Tax', 'qty' => 1, 'rate' => 500, 'amount' => 500],
            ],
            'status' => 'Sent',
        ]);

        $summary = $quotation->taxSummary();
        $this->assertEquals(2700.0, $summary['subtotal']);
        $this->assertEquals(0.0, $summary['gst_total']);
        $this->assertEquals(2700.0, $summary['grand_total']);
        $this->assertFalse($summary['items'][0]['has_gst']);
        $this->assertFalse($summary['items'][1]['has_gst']);

        // Updating status via PUT with legacy payload should succeed cleanly
        $updateRes = $this->actingAs($this->superAdmin, 'sanctum')->putJson("/api/quotations/{$quotation->id}", [
            'quotation_number' => 'QT-LEGACY-01',
            'date' => '2026-10-01',
            'total_amount' => 2700,
            'details' => $quotation->details,
            'status' => 'Accepted',
        ]);
        $updateRes->assertStatus(200);
        $this->assertEquals(2700.0, (float) $updateRes->json('total_amount'));
    }
}

