<?php

declare(strict_types=1);

namespace Marcolin\SocketIO\Tests\Unit\Engine;

use InvalidArgumentException;
use Marcolin\SocketIO\Engine\HealthCheck;
use Marcolin\SocketIO\Tests\Fake\FakeHttpExchange;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class HealthCheckTest extends TestCase
{
    public function testDefaultsToHealth(): void
    {
        self::assertSame('/health', (new HealthCheck())->path);
    }

    public function testMatchesThePathWithOrWithoutATrailingSlash(): void
    {
        $check = new HealthCheck('/ready/');

        self::assertSame('/ready', $check->path);
        self::assertTrue($check->matches('/ready'));
        self::assertTrue($check->matches('/ready/'));
        self::assertFalse($check->matches('/ready/x'));
        self::assertFalse($check->matches('/readyx'));
        self::assertFalse($check->matches('/'));
    }

    public function testTheRootPathMatchesOnlyItself(): void
    {
        $check = new HealthCheck('/');

        self::assertTrue($check->matches('/'));
        self::assertFalse($check->matches('/health'));
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function invalidPaths(): iterable
    {
        yield 'relative' => ['health'];
        yield 'empty' => [''];
        yield 'query' => ['/health?x=1'];
        yield 'fragment' => ['/health#x'];
        yield 'space' => ['/he alth'];
    }

    #[DataProvider('invalidPaths')]
    public function testRejectsInvalidPaths(string $path): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('"healthCheck" path must start with "/"');

        new HealthCheck($path);
    }

    public function testBuildsFromTheOption(): void
    {
        self::assertNull(HealthCheck::fromOption(false));
        self::assertEquals(new HealthCheck('/health'), HealthCheck::fromOption(true));
        self::assertEquals(new HealthCheck('/ready'), HealthCheck::fromOption('/ready'));
    }

    /**
     * @return iterable<string, array{mixed}>
     */
    public static function invalidOptions(): iterable
    {
        yield 'null' => [null];
        yield 'int' => [1];
        yield 'array' => [['path' => '/health']];
    }

    #[DataProvider('invalidOptions')]
    public function testRejectsInvalidOptions(mixed $option): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->expectExceptionMessage('"healthCheck" option must be a boolean or a path');

        HealthCheck::fromOption($option);
    }

    public function testAnswersOkWhileRunning(): void
    {
        $exchange = new FakeHttpExchange('GET', path: '/health');

        (new HealthCheck())->answer($exchange, false);

        self::assertSame(200, $exchange->status);
        self::assertSame('{"status":"ok"}', $exchange->responseBody);
        self::assertSame(
            ['Content-Type' => 'application/json', 'Cache-Control' => 'no-store'],
            $exchange->responseHeaders,
        );
    }

    public function testAnswers503WhileClosing(): void
    {
        $exchange = new FakeHttpExchange('GET', path: '/health');

        (new HealthCheck())->answer($exchange, true);

        self::assertSame(503, $exchange->status);
        self::assertSame('{"status":"closing"}', $exchange->responseBody);
    }

    public function testAnswersHeadWithoutABody(): void
    {
        $running = new FakeHttpExchange('HEAD', path: '/health');
        $closing = new FakeHttpExchange('HEAD', path: '/health');

        (new HealthCheck())->answer($running, false);
        (new HealthCheck())->answer($closing, true);

        self::assertSame(200, $running->status);
        self::assertSame('', $running->responseBody);
        self::assertSame(503, $closing->status);
        self::assertSame('', $closing->responseBody);
    }

    public function testRefusesOtherMethods(): void
    {
        $exchange = new FakeHttpExchange('POST', path: '/health');

        (new HealthCheck())->answer($exchange, false);

        self::assertSame(405, $exchange->status);
        self::assertSame('', $exchange->responseBody);
        self::assertSame('GET, HEAD', $exchange->responseHeaders['Allow']);
    }
}
