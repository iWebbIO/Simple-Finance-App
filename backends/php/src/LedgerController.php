<?php

declare(strict_types=1);

namespace FlatLedger;

use PDO;

final class LedgerController
{
    public const VERSION = '1.0.0';

    private PDO $pdo;
    private Auth $auth;

    public function __construct(Database $db, Auth $auth)
    {
        $this->pdo = $db->pdo();
        $this->auth = $auth;
    }

    public static function utcNowIso(): string
    {
        return gmdate('Y-m-d\TH:i:s\Z');
    }

    /**
     * @return array<string, mixed>
     */
    public function health(): array
    {
        return [
            'status' => 'ok',
            'backend' => 'php',
            'version' => self::VERSION,
        ];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{status: int, data: array<string, mixed>}
     */
    public function register(array $body): array
    {
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        $name = trim((string) ($body['name'] ?? ''));

        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return ['status' => 400, 'data' => ['error' => 'Please enter a valid email address']];
        }
        if (strlen($password) < 8) {
            return ['status' => 400, 'data' => ['error' => 'Password must be at least 8 characters']];
        }
        if ($name === '') {
            return ['status' => 400, 'data' => ['error' => 'Name is required']];
        }

        $check = $this->pdo->prepare('SELECT 1 FROM users WHERE email = ?');
        $check->execute([$email]);
        if ($check->fetch() !== false) {
            return ['status' => 409, 'data' => ['error' => 'An account with this email already exists']];
        }

        $userId = Auth::randomId('usr', 6);
        $createdAt = self::utcNowIso();
        $hash = Auth::hashPassword($password);

        $stmt = $this->pdo->prepare(
            'INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
        );
        $stmt->execute([$userId, $email, $name, $hash, $createdAt]);

        $user = [
            'id' => $userId,
            'email' => $email,
            'name' => $name,
            'createdAt' => $createdAt,
        ];

        return [
            'status' => 201,
            'data' => [
                'user' => $user,
                'token' => $this->auth->createJwt($user),
            ],
        ];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{status: int, data: array<string, mixed>}
     */
    public function login(array $body): array
    {
        $email = strtolower(trim((string) ($body['email'] ?? '')));
        $password = (string) ($body['password'] ?? '');

        $stmt = $this->pdo->prepare(
            'SELECT id, email, name, password_hash, created_at FROM users WHERE email = ?'
        );
        $stmt->execute([$email]);
        $row = $stmt->fetch();

        if (!is_array($row) || !Auth::verifyPassword($password, (string) $row['password_hash'])) {
            return ['status' => 401, 'data' => ['error' => 'Invalid email or password']];
        }

        $user = [
            'id' => (string) $row['id'],
            'email' => (string) $row['email'],
            'name' => (string) $row['name'],
            'createdAt' => (string) $row['created_at'],
        ];

        return [
            'status' => 200,
            'data' => [
                'user' => $user,
                'token' => $this->auth->createJwt($user),
            ],
        ];
    }

    /**
     * @return array{user: array<string, string>, jti: string, exp: int}|null
     */
    public function authenticate(?string $authHeader): ?array
    {
        if ($authHeader === null || !str_starts_with($authHeader, 'Bearer ')) {
            return null;
        }
        $token = trim(substr($authHeader, 7));
        $payload = $this->auth->verifyJwt($token);
        if ($payload === null) {
            return null;
        }

        $jti = (string) ($payload['jti'] ?? '');
        $revStmt = $this->pdo->prepare('SELECT 1 FROM revoked_tokens WHERE jti = ?');
        $revStmt->execute([$jti]);
        if ($revStmt->fetch() !== false) {
            return null;
        }

        $userStmt = $this->pdo->prepare('SELECT id, email, name, created_at FROM users WHERE id = ?');
        $userStmt->execute([(string) ($payload['sub'] ?? '')]);
        $row = $userStmt->fetch();
        if (!is_array($row)) {
            return null;
        }

        return [
            'user' => [
                'id' => (string) $row['id'],
                'email' => (string) $row['email'],
                'name' => (string) $row['name'],
                'createdAt' => (string) $row['created_at'],
            ],
            'jti' => $jti,
            'exp' => (int) ($payload['exp'] ?? 0),
        ];
    }

    /**
     * @param array{user: array<string, string>, jti: string, exp: int} $ctx
     * @return array{status: int, data: array<string, mixed>}
     */
    public function logout(array $ctx): array
    {
        $cleanup = $this->pdo->prepare('DELETE FROM revoked_tokens WHERE expires_at < ?');
        $cleanup->execute([time()]);

        $stmt = $this->pdo->prepare(
            'INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)'
        );
        $stmt->execute([$ctx['jti'], $ctx['exp']]);

        return ['status' => 200, 'data' => ['ok' => true]];
    }

    /**
     * @return array{status: int, data: array<string, mixed>}
     */
    public function getLedger(string $userId): array
    {
        $stmt = $this->pdo->prepare('SELECT state_json FROM ledgers WHERE user_id = ?');
        $stmt->execute([$userId]);
        $row = $stmt->fetch();

        if (!is_array($row)) {
            return ['status' => 200, 'data' => ['ledger' => null]];
        }

        return ['status' => 200, 'data' => ['ledger' => json_decode((string) $row['state_json'], true)]];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{status: int, data: array<string, mixed>}
     */
    public function putLedger(string $userId, array $body): array
    {
        foreach (['version', 'settings', 'accounts', 'transactions', 'recurring'] as $field) {
            if (!array_key_exists($field, $body)) {
                return ['status' => 400, 'data' => ['error' => "Missing required ledger field: {$field}"]];
            }
        }
        if (!is_array($body['settings']) || !is_array($body['accounts']) || !is_array($body['transactions']) || !is_array($body['recurring'])) {
            return ['status' => 400, 'data' => ['error' => 'Invalid ledger structure']];
        }

        $updatedAt = $this->saveState($userId, $body);
        return ['status' => 200, 'data' => ['ok' => true, 'updatedAt' => $updatedAt]];
    }

    /**
     * @return array{status: int, data: array<string, mixed>}
     */
    public function listAccounts(string $userId): array
    {
        $state = $this->loadOrInitState($userId);
        return ['status' => 200, 'data' => ['accounts' => $state['accounts']]];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{status: int, data: array<string, mixed>}
     */
    public function createAccount(string $userId, array $body): array
    {
        $name = trim((string) ($body['name'] ?? ''));
        if ($name === '') {
            return ['status' => 400, 'data' => ['error' => 'Account name is required']];
        }

        $account = [
            'id' => (string) ($body['id'] ?? Auth::randomId('acc', 4)),
            'name' => $name,
            'note' => trim((string) ($body['note'] ?? '')),
            'openingBalance' => (float) ($body['openingBalance'] ?? 0),
            'createdAt' => (string) ($body['createdAt'] ?? self::utcNowIso()),
        ];

        $state = $this->loadOrInitState($userId);
        $state['accounts'] = array_values(array_filter(
            $state['accounts'],
            static fn (array $a): bool => ($a['id'] ?? '') !== $account['id']
        ));
        $state['accounts'][] = $account;
        $this->saveState($userId, $state);

        return ['status' => 201, 'data' => ['account' => $account]];
    }

    /**
     * @return array{status: int, data: array<string, mixed>}
     */
    public function deleteAccount(string $userId, string $accountId): array
    {
        $state = $this->loadOrInitState($userId);
        $before = count($state['accounts']);
        $state['accounts'] = array_values(array_filter(
            $state['accounts'],
            static fn (array $a): bool => ($a['id'] ?? '') !== $accountId
        ));
        if (count($state['accounts']) === $before) {
            return ['status' => 404, 'data' => ['error' => 'Account not found']];
        }
        $this->saveState($userId, $state);
        return ['status' => 200, 'data' => ['ok' => true]];
    }

    /**
     * @param array<string, string> $query
     * @return array{status: int, data: array<string, mixed>}
     */
    public function listTransactions(string $userId, array $query): array
    {
        $state = $this->loadOrInitState($userId);
        $txs = $state['transactions'];

        if (!empty($query['type'])) {
            $type = $query['type'];
            $txs = array_values(array_filter($txs, static fn (array $t): bool => ($t['type'] ?? '') === $type));
        }
        if (!empty($query['accountId'])) {
            $accId = $query['accountId'];
            $txs = array_values(array_filter(
                $txs,
                static fn (array $t): bool => ($t['accountId'] ?? '') === $accId || ($t['toAccountId'] ?? '') === $accId
            ));
        }

        return ['status' => 200, 'data' => ['transactions' => $txs]];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{status: int, data: array<string, mixed>}
     */
    public function createTransaction(string $userId, array $body): array
    {
        $type = (string) ($body['type'] ?? '');
        if (!in_array($type, ['in', 'out', 'transfer'], true)) {
            return ['status' => 400, 'data' => ['error' => "type must be 'in', 'out', or 'transfer'"]];
        }
        $amount = (float) ($body['amount'] ?? 0);
        if ($amount <= 0) {
            return ['status' => 400, 'data' => ['error' => 'amount must be greater than 0']];
        }
        $description = trim((string) ($body['description'] ?? ''));
        if ($description === '') {
            return ['status' => 400, 'data' => ['error' => 'description is required']];
        }

        $tx = [
            'id' => (string) ($body['id'] ?? Auth::randomId('tx', 4)),
            'date' => (string) ($body['date'] ?? gmdate('Y-m-d')),
            'type' => $type,
            'amount' => round($amount, 2),
            'description' => $description,
            'category' => (string) ($body['category'] ?? ($type === 'transfer' ? 'Transfer' : 'General')),
            'accountId' => (string) ($body['accountId'] ?? ''),
            'note' => (string) ($body['note'] ?? ''),
            'createdAt' => (string) ($body['createdAt'] ?? self::utcNowIso()),
        ];
        if (!empty($body['toAccountId'])) {
            $tx['toAccountId'] = (string) $body['toAccountId'];
        }

        $state = $this->loadOrInitState($userId);
        array_unshift($state['transactions'], $tx);
        $this->saveState($userId, $state);

        return ['status' => 201, 'data' => ['transaction' => $tx]];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{status: int, data: array<string, mixed>}
     */
    public function updateTransaction(string $userId, string $txId, array $body): array
    {
        $state = $this->loadOrInitState($userId);
        $updated = null;
        foreach ($state['transactions'] as $idx => $existing) {
            if (($existing['id'] ?? '') === $txId) {
                $merged = array_merge($existing, $body, ['id' => $txId]);
                $state['transactions'][$idx] = $merged;
                $updated = $merged;
                break;
            }
        }
        if ($updated === null) {
            return ['status' => 404, 'data' => ['error' => 'Transaction not found']];
        }
        $this->saveState($userId, $state);
        return ['status' => 200, 'data' => ['transaction' => $updated]];
    }

    /**
     * @return array{status: int, data: array<string, mixed>}
     */
    public function deleteTransaction(string $userId, string $txId): array
    {
        $state = $this->loadOrInitState($userId);
        $before = count($state['transactions']);
        $state['transactions'] = array_values(array_filter(
            $state['transactions'],
            static fn (array $t): bool => ($t['id'] ?? '') !== $txId
        ));
        if (count($state['transactions']) === $before) {
            return ['status' => 404, 'data' => ['error' => 'Transaction not found']];
        }
        $this->saveState($userId, $state);
        return ['status' => 200, 'data' => ['ok' => true]];
    }

    /**
     * @return array{status: int, data: array<string, mixed>}
     */
    public function listRecurring(string $userId): array
    {
        $state = $this->loadOrInitState($userId);
        return ['status' => 200, 'data' => ['recurring' => $state['recurring']]];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{status: int, data: array<string, mixed>}
     */
    public function createRecurring(string $userId, array $body): array
    {
        $type = (string) ($body['type'] ?? '');
        if (!in_array($type, ['in', 'out'], true)) {
            return ['status' => 400, 'data' => ['error' => "type must be 'in' or 'out'"]];
        }

        $day = max(1, min(28, (int) ($body['dayOfMonth'] ?? 1)));
        $item = [
            'id' => (string) ($body['id'] ?? Auth::randomId('rec', 4)),
            'type' => $type,
            'amount' => round((float) ($body['amount'] ?? 0), 2),
            'description' => trim((string) ($body['description'] ?? '')),
            'category' => (string) ($body['category'] ?? 'General'),
            'accountId' => (string) ($body['accountId'] ?? ''),
            'dayOfMonth' => $day,
        ];
        if (!empty($body['lastLoggedMonth'])) {
            $item['lastLoggedMonth'] = (string) $body['lastLoggedMonth'];
        }

        $state = $this->loadOrInitState($userId);
        $state['recurring'][] = $item;
        $this->saveState($userId, $state);

        return ['status' => 201, 'data' => ['item' => $item]];
    }

    /**
     * @return array{status: int, data: array<string, mixed>}
     */
    public function deleteRecurring(string $userId, string $itemId): array
    {
        $state = $this->loadOrInitState($userId);
        $before = count($state['recurring']);
        $state['recurring'] = array_values(array_filter(
            $state['recurring'],
            static fn (array $r): bool => ($r['id'] ?? '') !== $itemId
        ));
        if (count($state['recurring']) === $before) {
            return ['status' => 404, 'data' => ['error' => 'Recurring item not found']];
        }
        $this->saveState($userId, $state);
        return ['status' => 200, 'data' => ['ok' => true]];
    }

    /**
     * @return array<string, mixed>
     */
    private function loadOrInitState(string $userId): array
    {
        $stmt = $this->pdo->prepare('SELECT state_json FROM ledgers WHERE user_id = ?');
        $stmt->execute([$userId]);
        $row = $stmt->fetch();

        if (!is_array($row)) {
            return [
                'version' => 1,
                'settings' => ['workspaceName' => 'My Ledger', 'currency' => 'USD'],
                'accounts' => [],
                'transactions' => [],
                'recurring' => [],
                'updatedAt' => self::utcNowIso(),
            ];
        }

        $decoded = json_decode((string) $row['state_json'], true);
        return is_array($decoded) ? $decoded : [];
    }

    /**
     * @param array<string, mixed> $state
     */
    private function saveState(string $userId, array $state): string
    {
        $now = self::utcNowIso();
        $state['updatedAt'] = $now;
        $json = (string) json_encode($state, JSON_UNESCAPED_SLASHES);

        $stmt = $this->pdo->prepare(
            'INSERT INTO ledgers (user_id, state_json, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at'
        );
        $stmt->execute([$userId, $json, $now]);

        return $now;
    }
}
