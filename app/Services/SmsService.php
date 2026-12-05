<?php

namespace App\Services;

use App\Http\Controllers\SettingsController;
use App\Models\Booking;
use App\Models\Quotation;
use App\Models\Setting;
use App\Models\SmsLog;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class SmsService
{
    /**
     * Standard fallback gateway URL if none configured in settings.
     */
    public const DEFAULT_GATEWAY_URL = 'https://smsweb.smsleases.com/app/smsapi/index.php?key=569AA885995E9C&campaign=0&routeid=9&type=text&contacts=[MobileNo]&senderid=ROVRAJ&msg=[Message]&template_id=[TemplateID]';

    /**
     * Send Quotation SMS to customer when quotation is created or shared.
     */
    public function sendQuotationSms(Quotation $quotation): array
    {
        $lead = $quotation->lead;
        $phone = $lead?->phone;
        $customerName = $lead?->client_name ?: 'Valued Customer';
        $quoteNumber = $quotation->quotation_number;
        $publicUrl = $quotation->public_url;

        if (empty($phone)) {
            Log::warning("Cannot send quotation SMS: Lead phone is empty for Quotation #{$quoteNumber}");
            return ['success' => false, 'error' => 'Customer phone number is missing.'];
        }

        return $this->sendTemplateSms(
            templateTitle: 'Quotation',
            rawPhone: $phone,
            variables: [$customerName, $quoteNumber, $publicUrl],
            quotationId: $quotation->id
        );
    }

    /**
     * Send Booking Confirmation SMS to customer when booking is confirmed/created.
     */
    public function sendBookingConfirmationSms(Booking $booking): array
    {
        $client = $booking->client;
        $phone = $client?->phone;
        $customerName = $client?->name ?: 'Valued Guest';
        $bookingRef = 'BK-' . $booking->id;
        $publicUrl = $booking->public_url;

        if (empty($phone)) {
            Log::warning("Cannot send booking confirmation SMS: Client phone is empty for Booking #{$booking->id}");
            return ['success' => false, 'error' => 'Client phone number is missing.'];
        }

        return $this->sendTemplateSms(
            templateTitle: 'Booking Confirmations',
            rawPhone: $phone,
            variables: [$customerName, $bookingRef, $publicUrl],
            bookingId: $booking->id
        );
    }

    /**
     * Send Driver Allocation SMS to customer when vehicle and driver are allotted.
     */
    public function sendDriverAllocatedSms(Booking $booking): array
    {
        $client = $booking->client;
        $phone = $client?->phone;
        $customerName = $client?->name ?: 'Valued Guest';
        $bookingRef = 'BK-' . $booking->id;
        $publicUrl = $booking->public_url;

        if (empty($phone)) {
            Log::warning("Cannot send driver allocation SMS: Client phone is empty for Booking #{$booking->id}");
            return ['success' => false, 'error' => 'Client phone number is missing.'];
        }

        return $this->sendTemplateSms(
            templateTitle: 'Driver Allocated',
            rawPhone: $phone,
            variables: [$customerName, $bookingRef, $publicUrl],
            bookingId: $booking->id
        );
    }

    /**
     * Send Booking Complete SMS to customer when trip finishes and feedback link is shared.
     */
    public function sendBookingCompletedSms(Booking $booking): array
    {
        $client = $booking->client;
        $phone = $client?->phone;
        $customerName = $client?->name ?: 'Valued Guest';
        $bookingRef = 'BK-' . $booking->id;
        $publicUrl = $booking->public_url;

        if (empty($phone)) {
            Log::warning("Cannot send booking completed SMS: Client phone is empty for Booking #{$booking->id}");
            return ['success' => false, 'error' => 'Client phone number is missing.'];
        }

        return $this->sendTemplateSms(
            templateTitle: 'Booking Complete',
            rawPhone: $phone,
            variables: [$customerName, $bookingRef, $publicUrl],
            bookingId: $booking->id
        );
    }

    /**
     * Core dispatch engine: prepares variables, fills template, calls gateway and logs.
     */
    public function sendTemplateSms(
        string $templateTitle,
        string $rawPhone,
        array $variables,
        ?int $bookingId = null,
        ?int $quotationId = null
    ): array {
        // 1. Sanitize phone number
        $cleanPhone = $this->sanitizePhone($rawPhone);
        if (strlen($cleanPhone) < 10) {
            SmsLog::create([
                'recipient' => $rawPhone,
                'template_title' => $templateTitle,
                'message' => 'Failed: Invalid phone number',
                'status' => 'failed',
                'response_body' => "Phone number '{$rawPhone}' has less than 10 digits.",
                'booking_id' => $bookingId,
                'quotation_id' => $quotationId,
            ]);

            return ['success' => false, 'error' => "Invalid phone number: {$rawPhone}"];
        }

        // 2. Fetch and find matching template
        $templates = Setting::getJson('sms_templates', SettingsController::defaultSmsTemplates());
        $matched = null;

        foreach ($templates as $tpl) {
            if (strcasecmp(trim($tpl['title']), trim($templateTitle)) === 0) {
                $matched = $tpl;
                break;
            }
        }

        // Fallback to default templates if user removed or renamed
        if (!$matched) {
            foreach (SettingsController::defaultSmsTemplates() as $tpl) {
                if (strcasecmp(trim($tpl['title']), trim($templateTitle)) === 0) {
                    $matched = $tpl;
                    break;
                }
            }
        }

        if (!$matched) {
            return ['success' => false, 'error' => "SMS template not found for: {$templateTitle}"];
        }

        $templateId = $matched['template_id'] ?? '';
        $rawMessage = $matched['message'] ?? '';

        // 3. Fill sequential placeholders {#alp#} or {#var#}
        $finalMessage = $this->fillPlaceholders($rawMessage, $variables);

        // 4. Construct Gateway URL
        $smsConfig = Setting::getJson('sms', []);
        $gatewayUrl = !empty($smsConfig['url']) ? $smsConfig['url'] : self::DEFAULT_GATEWAY_URL;

        $targetUrl = str_replace(
            ['[MobileNo]', '[Message]', '[TemplateID]'],
            [$cleanPhone, rawurlencode($finalMessage), $templateId],
            $gatewayUrl
        );

        $safeUrlForLog = preg_replace('/key=[^&]+/', 'key=***', $targetUrl);

        // 5. Dispatch HTTP GET request to gateway
        try {
            Log::info($targetUrl, ['booking_id' => $bookingId, 'quotation_id' => $quotationId]);
            $response = Http::timeout(10)->get($targetUrl);
            $httpCode = $response->status();
            $body = $response->body();
            [$isSuccess, $gatewayError] = $this->evaluateGatewayResponse($httpCode, $body, $response->successful());

            $log = SmsLog::create([
                'recipient' => $cleanPhone,
                'template_title' => $templateTitle,
                'template_id' => $templateId,
                'message' => $finalMessage,
                'gateway_url' => $safeUrlForLog,
                'status' => $isSuccess ? 'sent' : 'failed',
                'http_code' => $httpCode,
                'response_body' => substr($body, 0, 1000),
                'booking_id' => $bookingId,
                'quotation_id' => $quotationId,
            ]);

            if (!$isSuccess) {
                Log::warning("SMS dispatch failed for {$cleanPhone} [{$templateTitle}] (Log ID: {$log->id}): {$gatewayError}");

                return [
                    'success' => false,
                    'error' => $gatewayError,
                    'log_id' => $log->id,
                    'message' => $finalMessage,
                    'recipient' => $cleanPhone,
                    'http_code' => $httpCode,
                    'response' => $body,
                ];
            }

            Log::info("SMS dispatched successfully to {$cleanPhone} [{$templateTitle}] (Log ID: {$log->id})");

            return [
                'success' => true,
                'log_id' => $log->id,
                'message' => $finalMessage,
                'recipient' => $cleanPhone,
                'http_code' => $httpCode,
                'response' => $body,
            ];
        } catch (\Throwable $e) {
            $log = SmsLog::create([
                'recipient' => $cleanPhone,
                'template_title' => $templateTitle,
                'template_id' => $templateId,
                'message' => $finalMessage,
                'gateway_url' => $safeUrlForLog,
                'status' => 'failed',
                'http_code' => 500,
                'response_body' => 'HTTP Exception: ' . $e->getMessage(),
                'booking_id' => $bookingId,
                'quotation_id' => $quotationId,
            ]);

            Log::error("SMS Gateway Exception to {$cleanPhone}: " . $e->getMessage());

            return [
                'success' => false,
                'error' => $e->getMessage(),
                'log_id' => $log->id,
                'message' => $finalMessage,
            ];
        }
    }

    /**
     * Evaluate whether the SMS gateway response actually succeeded.
     * Some gateways return HTTP 200 while reporting failure inside the response body.
     *
     * @return array{0: bool, 1: ?string}
     */
    protected function evaluateGatewayResponse(int $httpCode, string $body, bool $httpSuccessful): array
    {
        if (!$httpSuccessful) {
            $summary = $this->extractReadableGatewayError($body);

            return [
                false,
                $summary !== '' ? "SMS gateway error (HTTP {$httpCode}): {$summary}" : "SMS gateway returned HTTP {$httpCode}.",
            ];
        }

        $trimmed = trim($body);
        $decoded = json_decode($trimmed, true);
        if (is_array($decoded)) {
            $status = strtolower((string) ($decoded['status'] ?? ''));
            if (in_array($status, ['error', 'fail', 'failed'], true) || ($decoded['success'] ?? null) === false) {
                $msg = (string) ($decoded['error'] ?? $decoded['message'] ?? 'SMS gateway reported failure.');

                return [false, $msg];
            }
        }

        $plainText = trim(preg_replace('/\s+/', ' ', strip_tags(str_replace(['<br>', '<br/>', '<br />', '</p>'], ' ', $trimmed))) ?? '');

        $errorPatterns = [
            '/\bnot\s+sent\b/i',
            '/\bconnection\s+refused\b/i',
            '/\b(connection\s+timed\s+out|unable\s+to\s+connect|could\s+not\s+connect)\b/i',
            '/\b(failed\s+to\s+send|delivery\s+failed|sending\s+failed)\b/i',
            '/\b(invalid\s+(api\s*key|key|sender|template|mobile|number|route|username|password|credentials)|insufficient\s+(balance|credits)|unauthorized|authentication\s+failed)\b/i',
            '/^\s*error\b/i',
        ];

        foreach ($errorPatterns as $pattern) {
            if (preg_match($pattern, $plainText)) {
                $summary = $this->extractReadableGatewayError($body);

                return [
                    false,
                    $summary !== '' ? "SMS not sent: {$summary}" : 'SMS gateway failed to send the message.',
                ];
            }
        }

        return [true, null];
    }

    /**
     * Extract a clean single-line error message from HTML or text gateway responses.
     */
    protected function extractReadableGatewayError(string $body): string
    {
        $withSpaces = str_replace(['<br>', '<br/>', '<br />', '</p>'], ' ', $body);
        $plain = strip_tags($withSpaces);
        $plain = preg_replace('/\bSMS-SHOOT-ID\/[^\s]+/i', '', $plain);
        $plain = trim(preg_replace('/\s+/', ' ', $plain ?? '') ?? '');

        return substr($plain, 0, 300);
    }

    /**
     * Replace sequential placeholders {#alp#} or {#var#} with given values.
     */
    public function fillPlaceholders(string $template, array $variables): string
    {
        $index = 0;
        return preg_replace_callback('/\{#(?:alp|var)#\}/i', function () use (&$index, $variables) {
            $val = $variables[$index] ?? '';
            $index++;
            return $val;
        }, $template);
    }

    /**
     * Normalize Indian mobile phone number into 10 clean digits.
     */
    public function sanitizePhone(?string $phone): string
    {
        if (!$phone) {
            return '';
        }

        $digits = preg_replace('/[^0-9]/', '', $phone);

        // If prefixed with 91 and total length is 12 (e.g., 919829012345)
        if (strlen($digits) === 12 && str_starts_with($digits, '91')) {
            $digits = substr($digits, 2);
        }
        // If prefixed with 0 and total length is 11 (e.g., 09829012345)
        elseif (strlen($digits) === 11 && str_starts_with($digits, '0')) {
            $digits = substr($digits, 1);
        }

        return $digits;
    }
}
