<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Lead extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'branch_id',
        'external_enquiry_id',
        'client_name',
        'phone',
        'email',
        'source',
        'requirements',
        'status',
    ];

    protected $casts = [
        'external_enquiry_id' => 'integer',
    ];

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function branch()
    {
        return $this->belongsTo(Branch::class);
    }

    public function followups()
    {
        return $this->hasMany(Followup::class);
    }

    public function quotations()
    {
        return $this->hasMany(Quotation::class);
    }
}
