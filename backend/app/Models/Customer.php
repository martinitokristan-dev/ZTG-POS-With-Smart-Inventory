<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Customer extends Model
{
    use HasFactory;

    /** Generic walk-in customer placeholder names (lowercase). */
    public const WALK_IN_NAMES = ['walk-in', 'walk-in customer'];

    protected $fillable = [
        'name',
        'phone',
        'email',
        'tin',
        'address',
    ];

    /**
     * Check whether a customer name represents a generic walk-in placeholder.
     *
     * @param  string|null  $name
     * @return bool
     */
    public static function isWalkInName(?string $name): bool
    {
        return in_array(mb_strtolower(trim((string) ($name ?? ''))), self::WALK_IN_NAMES, true);
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(Transaction::class);
    }

    public function reservations(): HasMany
    {
        return $this->hasMany(Reservation::class);
    }
}
