# Security policy

## Supported versions

The package is in 0.x: fixes go into the latest minor release only.

| Version | Supported |
|---|---|
| 0.6.x | yes |
| older | no |

## Reporting a vulnerability

Please don't open a public issue. Report it privately through GitHub: on the repository's **Security** tab, choose **Report a vulnerability**.

Include what you can of:

- the package version, the PHP version and the Workerman event loop (`select`, `event` or Swoole);
- what an attacker sends (HTTP requests, WebSocket frames or Socket.IO packets) and what happens;
- the server options and adapter involved.

You'll get an answer within a week. Once a fix is ready, it's released and the advisory is published with credit to you, unless you'd rather stay anonymous.

## Scope

The server faces untrusted clients, so these matter most:

- the Engine.IO and Socket.IO parsers and the handling of malformed input;
- memory or CPU exhaustion from a client within the configured limits (`maxPayload`, `maxAttachments`, timeouts);
- CORS, `allowRequest`, middlewares or the Admin UI's authentication letting a request through that they should refuse;
- messages between processes (`ChannelAdapter`, `RedisAdapter`, `RedisStreamsAdapter`, `Emitter`) that create objects or run code.

A Redis server or channel server that an attacker controls is out of scope: those are trusted parts of the deployment.
