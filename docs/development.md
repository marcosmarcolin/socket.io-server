# Development

Everything runs in Docker; PHP and Composer are not needed on the host.

`composer.lock` is committed, so local runs and CI use the same versions of PHPUnit, phpcs and PHPStan, and a new release of one of them can't fail a pull request that didn't change anything. To move to newer versions, run `docker compose run --rm php composer update` (PHP 8.1, the lowest supported version), fix what the tools report, and commit the lock with the fixes. Users of the package aren't affected: Composer ignores a library's lock.

```sh
docker compose run --rm php composer install
docker compose run --rm php vendor/bin/phpunit
docker compose run --rm php composer lint      # phpcs (PSR-12) and PHPStan (level max)
tests/Compliance/engine-io.sh                  # the official Engine.IO v4 test suite
tests/Compliance/socket-io.sh                  # the official Socket.IO v5 test suite
tests/Integration/run.sh                       # the official socket.io-client against this server
tests/Integration/run.sh multi-process         # the same over two processes and a channel server
tests/Integration/run.sh multi-process-redis   # the same two processes, joined by Redis over TLS
tests/Integration/run.sh multi-process-redis-streams  # the same, joined by a Redis stream over TLS
tests/Integration/run.sh examples              # every example, each against its test
tests/Integration/run.sh admin                 # the Admin UI's protocol, with the official client
tests/Integration/run.sh recovery              # connection state recovery, with the official client
tests/Integration/run.sh recovery-processes    # the same over two processes, one port each
tests/Integration/run.sh recovery-streams      # the same joined by a Redis stream, recovering on either process
tests/Load/run.sh                              # the load test; see docs/performance.md
tests/Load/room.sh                             # the latency of broadcasts to a room, clients over 10 containers
DURATION=1200 tests/Soak/run.sh                # the soak test: clients come and go for 20 minutes
LOOP=swoole tests/Integration/run.sh           # any of the scripts above on another event loop
```

`LOOP=select`, `event` or `swoole` runs the server of the compliance, integration and load scripts on that Workerman event loop, in the image of `tests/Load/Dockerfile`, which has the `event` extension, or of `tests/Load/swoole.Dockerfile`, on the Swoole project's PHP image. With `LOOP`, `PHP_VERSION` (8.1 by default) picks the PHP of `tests/Load/Dockerfile`, and `JIT=1` turns OPcache and its tracing JIT on. CI runs the suites and the integration tests on Swoole too.

## Secret scanning

[gitleaks](https://github.com/gitleaks/gitleaks) runs in Docker and blocks commits that add secrets. Enable the hook once per clone:

```sh
git config core.hooksPath .githooks
```

Docker must be running to commit. CI also scans the whole history on every pull request.
