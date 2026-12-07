<?php

declare(strict_types=1);

namespace Marcolin\SocketIO\Engine;

use InvalidArgumentException;
use Marcolin\SocketIO\Engine\Transport\HttpExchange;

/**
 * The `healthCheck` option: a path, outside the Engine.IO one, that load balancers and orchestrators probe.
 *
 * It answers 200 while the server runs and 503 once it is closing, so traffic drains away. It skips CORS, engine
 * middlewares and allowRequest, which would refuse a probe, and its answer says nothing about the clients.
 */
final class HealthCheck
{
    public const DEFAULT_PATH = '/health';

    private const HEADERS = ['Content-Type' => 'application/json', 'Cache-Control' => 'no-store'];

    /** The path, without a trailing slash unless it is "/". */
    public readonly string $path;

    /**
     * @throws InvalidArgumentException for a path that doesn't start with "/" or has a query
     */
    public function __construct(string $path = self::DEFAULT_PATH)
    {
        if (! str_starts_with($path, '/') || preg_match('/[?#\s]/', $path) === 1) {
            throw new InvalidArgumentException(
                sprintf('The "healthCheck" path must start with "/" and have no query, got "%s"', $path),
            );
        }
        $this->path = $path === '/' ? '/' : rtrim($path, '/');
    }

    /**
     * The option's array form: false (off, the default), true ("/health"), or a path.
     */
    public static function fromOption(mixed $option): ?self
    {
        return match (true) {
            $option === false => null,
            $option === true => new self(),
            is_string($option) => new self($option),
            default => throw new InvalidArgumentException('The "healthCheck" option must be a boolean or a path'),
        };
    }

    /**
     * Whether a request path is this one, with or without a trailing slash.
     */
    public function matches(string $path): bool
    {
        return $path === $this->path || $path === $this->path . '/';
    }

    public function answer(HttpExchange $exchange, bool $closing): void
    {
        $method = $exchange->method();
        if ($method !== 'GET' && $method !== 'HEAD') {
            $exchange->respond(405, '', ['Allow' => 'GET, HEAD'] + self::HEADERS);

            return;
        }
        $body = $closing ? '{"status":"closing"}' : '{"status":"ok"}';
        $exchange->respond($closing ? 503 : 200, $method === 'HEAD' ? '' : $body, self::HEADERS);
    }
}
