<?php

declare(strict_types=1);

require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/Auth.php';
require_once __DIR__ . '/../src/LedgerController.php';

use FlatLedger\Auth;
use FlatLedger\Database;
use FlatLedger\LedgerController;

$corsOrigin = getenv('CORS_ORIGIN') ?: '*';
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: ' . $corsOrigin);
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Authorization, Content-Type');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function sendJson(int $status, array $payload): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES);
    exit;
}

function readJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        sendJson(400, ['error' => 'Invalid JSON payload']);
    }
    return $decoded;
}

function getAuthHeader(): ?string
{
    if (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
        return (string) $_SERVER['HTTP_AUTHORIZATION'];
    }
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        foreach ($headers as $key => $value) {
            if (strtolower((string) $key) === 'authorization') {
                return (string) $value;
            }
        }
    }
    return null;
}

try {
    $dbPath = getenv('DATABASE_PATH') ?: (__DIR__ . '/../flatledger.db');
    $jwtSecret = getenv('JWT_SECRET') ?: 'flatledger-dev-secret-change-in-production';
    $jwtHours = (int) (getenv('JWT_EXPIRES_HOURS') ?: '168');

    $db = new Database($dbPath);
    $auth = new Auth($jwtSecret, $jwtHours);
    $controller = new LedgerController($db, $auth);

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $uriPath = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    $path = rtrim($uriPath, '/') ?: '/';

    // Public endpoints
    if ($method === 'GET' && $path === '/api/health') {
        sendJson(200, $controller->health());
    }
    if ($method === 'POST' && $path === '/api/auth/register') {
        $res = $controller->register(readJsonBody());
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'POST' && $path === '/api/auth/login') {
        $res = $controller->login(readJsonBody());
        sendJson($res['status'], $res['data']);
    }

    // Protected endpoints
    $ctx = $controller->authenticate(getAuthHeader());
    if ($ctx === null) {
        sendJson(401, ['error' => 'Unauthorized']);
    }
    $userId = $ctx['user']['id'];

    if ($method === 'GET' && $path === '/api/auth/me') {
        sendJson(200, ['user' => $ctx['user']]);
    }
    if ($method === 'POST' && $path === '/api/auth/logout') {
        $res = $controller->logout($ctx);
        sendJson($res['status'], $res['data']);
    }

    if ($method === 'GET' && $path === '/api/ledger') {
        $res = $controller->getLedger($userId);
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'PUT' && $path === '/api/ledger') {
        $res = $controller->putLedger($userId, readJsonBody());
        sendJson($res['status'], $res['data']);
    }

    if ($method === 'GET' && $path === '/api/accounts') {
        $res = $controller->listAccounts($userId);
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'POST' && $path === '/api/accounts') {
        $res = $controller->createAccount($userId, readJsonBody());
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'DELETE' && preg_match('#^/api/accounts/([^/]+)$#', $path, $m)) {
        $res = $controller->deleteAccount($userId, rawurldecode($m[1]));
        sendJson($res['status'], $res['data']);
    }

    if ($method === 'GET' && $path === '/api/transactions') {
        $res = $controller->listTransactions($userId, $_GET);
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'POST' && $path === '/api/transactions') {
        $res = $controller->createTransaction($userId, readJsonBody());
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'PUT' && preg_match('#^/api/transactions/([^/]+)$#', $path, $m)) {
        $res = $controller->updateTransaction($userId, rawurldecode($m[1]), readJsonBody());
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'DELETE' && preg_match('#^/api/transactions/([^/]+)$#', $path, $m)) {
        $res = $controller->deleteTransaction($userId, rawurldecode($m[1]));
        sendJson($res['status'], $res['data']);
    }

    if ($method === 'GET' && $path === '/api/recurring') {
        $res = $controller->listRecurring($userId);
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'POST' && $path === '/api/recurring') {
        $res = $controller->createRecurring($userId, readJsonBody());
        sendJson($res['status'], $res['data']);
    }
    if ($method === 'DELETE' && preg_match('#^/api/recurring/([^/]+)$#', $path, $m)) {
        $res = $controller->deleteRecurring($userId, rawurldecode($m[1]));
        sendJson($res['status'], $res['data']);
    }

    sendJson(404, ['error' => 'Route not found']);
} catch (Throwable $e) {
    sendJson(500, ['error' => 'Internal server error']);
}
