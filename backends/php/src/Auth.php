<?php

declare(strict_types=1);

namespace FlatLedger;

use RuntimeException;

final class Auth
{
    private string $secret;
    private int $expiresHours;

    public function __construct(string $secret, int $expiresHours = 168)
    {
        $this->secret = $secret;
        $this->expiresHours = $expiresHours;
    }

    public static function hashPassword(string $password): string
    {
        $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
        if ($hash === false) {
            throw new RuntimeException('Failed to hash password');
        }
        return $hash;
    }

    public static function verifyPassword(string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    public static function randomId(string $prefix, int $bytes = 6): string
    {
        return $prefix . '-' . bin2hex(random_bytes($bytes));
    }

    /**
     * @param array{id: string, email: string, name: string} $user
     */
    public function createJwt(array $user): string
    {
        $now = time();
        $header = ['alg' => 'HS256', 'typ' => 'JWT'];
        $payload = [
            'sub' => $user['id'],
            'email' => $user['email'],
            'name' => $user['name'],
            'jti' => bin2hex(random_bytes(16)),
            'iat' => $now,
            'exp' => $now + ($this->expiresHours * 3600),
        ];

        $h = self::b64UrlEncode((string) json_encode($header, JSON_UNESCAPED_SLASHES));
        $p = self::b64UrlEncode((string) json_encode($payload, JSON_UNESCAPED_SLASHES));
        $sig = hash_hmac('sha256', $h . '.' . $p, $this->secret, true);

        return $h . '.' . $p . '.' . self::b64UrlEncode($sig);
    }

    /**
     * @return array<string, mixed>|null
     */
    public function verifyJwt(string $token): ?array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            return null;
        }

        [$h, $p, $sig] = $parts;
        $expected = hash_hmac('sha256', $h . '.' . $p, $this->secret, true);
        $provided = self::b64UrlDecode($sig);

        if ($provided === null || !hash_equals($expected, $provided)) {
            return null;
        }

        $decoded = self::b64UrlDecode($p);
        if ($decoded === null) {
            return null;
        }

        $payload = json_decode($decoded, true);
        if (!is_array($payload)) {
            return null;
        }

        if (((int) ($payload['exp'] ?? 0)) < time()) {
            return null;
        }

        return $payload;
    }

    private static function b64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function b64UrlDecode(string $data): ?string
    {
        $pad = strlen($data) % 4;
        if ($pad > 0) {
            $data .= str_repeat('=', 4 - $pad);
        }
        $decoded = base64_decode(strtr($data, '-_', '+/'), true);
        return $decoded === false ? null : $decoded;
    }
}
