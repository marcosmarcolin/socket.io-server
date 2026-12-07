# Contributing

Bug reports, questions and pull requests are welcome.

## Issues

- **Questions:** ask in [Discussions](https://github.com/marcosmarcolin/socket.io-server/discussions).
- **Bugs:** use the bug report form. A server script and client code that reproduce it help most; the `logger` option ([configuration](docs/configuration.md)) shows what the server did.
- **Features:** open an issue before writing code, so we can agree on the API first. The package follows the Node.js reference implementation, so a feature that exists there is the easiest case.
- **Security issues:** never in a public issue; see [SECURITY.md](SECURITY.md).

Out of scope, unless a discussion changes that: `socket.io-client` 1.x and 2.x (Engine.IO v3, served by [workerman/phpsocket.io](https://github.com/walkor/phpsocket.io)), WebTransport, JSONP, custom parsers such as msgpack, dynamic namespaces, and compatibility with the Node.js Redis adapters.

## Pull requests

Everything runs in Docker; [docs/development.md](docs/development.md) has the commands. Before opening a pull request:

1. **Tests.** New behavior comes with tests, and a bug fix with a test that fails without it.
2. **Quality tools.** `docker compose run --rm php vendor/bin/phpunit` and `docker compose run --rm php composer lint` (phpcs PSR-12 and PHPStan at level `max`) pass. CI also runs the official Engine.IO and Socket.IO test suites and the official client.
3. **Docs.** The README, the guides in `docs/` and the examples match the change, and `CHANGELOG.md` has a line under `[Unreleased]` for anything users notice.
4. **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `test:` ...). Pull requests are squash-merged.

When unsure how something should behave, the official specs and the reference implementation in [socketio/socket.io](https://github.com/socketio/socket.io) decide, not memory.

Code, comments, docs and commits are in English. Run `git config core.hooksPath .githooks` once after cloning, so gitleaks checks each commit for secrets.
