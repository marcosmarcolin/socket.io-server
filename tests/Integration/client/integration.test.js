// Integration tests with the official socket.io-client, against tests/Integration/server.php.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { io, Manager } from "socket.io-client";

const URL = "http://localhost:3000";
const TIMEOUT = { timeout: 10_000 };

// Every scenario runs with each way of connecting.
const MODES = {
  polling: { transports: ["polling"] },
  websocket: { transports: ["websocket"] },
  upgrade: { transports: ["polling", "websocket"] },
};

const open = new Set();

function client(mode, namespace = "/", options = {}) {
  const socket = io(URL + namespace, {
    forceNew: true,
    reconnection: false,
    ...MODES[mode],
    ...options,
  });
  open.add(socket);
  return socket;
}

function next(emitter, event) {
  return new Promise((resolve) => emitter.once(event, (...args) => resolve(args)));
}

async function connected(mode, namespace = "/", options = {}) {
  const socket = client(mode, namespace, options);
  await next(socket, "connect");
  return socket;
}

// Collects an event, to check later that it did or didn't arrive.
function record(socket, event) {
  const received = [];
  socket.on(event, (...args) => received.push(args));
  return received;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

after(() => {
  for (const socket of open) {
    socket.disconnect();
  }
});

describe("http compression", () => {
  // A raw polling session: the handshake, a CONNECT to "/", then each request and its answer.
  async function session() {
    const base = `${URL}/socket.io/?EIO=4&transport=polling`;
    const [, sid] = /"sid":"([^"]+)"/.exec(await (await fetch(base)).text());
    const url = `${base}&sid=${sid}`;
    await fetch(url, { method: "POST", body: "40" });
    await (await fetch(url)).text();
    return url;
  }

  async function bigAnswer(url, compress) {
    await fetch(url, { method: "POST", body: `42["big",4000,${compress}]` });
    const response = await fetch(url, { headers: { "Accept-Encoding": "gzip" } });
    return { encoding: response.headers.get("content-encoding"), body: await response.text() };
  }

  test("a big polling answer is gzipped, and compress(false) leaves it plain", TIMEOUT, async () => {
    const url = await session();

    const compressed = await bigAnswer(url, true);
    const plain = await bigAnswer(url, false);

    assert.equal(compressed.encoding, "gzip");
    assert.equal(compressed.body, `42["big","${"x".repeat(4000)}"]`);
    assert.equal(plain.encoding, null);
    assert.equal(plain.body, `42["big","${"x".repeat(4000)}"]`);
  });

  test("big messages go deflated both ways over WebSocket", TIMEOUT, async () => {
    const socket = await connected("websocket");
    const text = "é".repeat(30000);
    // Node's ws offers the extension by default, so this connection negotiated it.
    assert.match(await socket.emitWithAck("ws-extensions"), /^permessage-deflate/);

    // The client deflates its frame and the server inflates it; the answer goes back deflated.
    assert.equal(await socket.emitWithAck("echo", text), text);

    const big = next(socket, "big");
    socket.emit("big", 100000, true);
    assert.equal((await big)[0], "x".repeat(100000));
  });

  test("the official client reads compressed answers over polling", TIMEOUT, async () => {
    const socket = await connected("polling");

    const big = next(socket, "big");
    socket.emit("big", 50000, true);

    assert.equal((await big)[0], "x".repeat(50000));
  });
});

describe("health check", () => {
  test("GET /health answers 200, HEAD without a body, other methods 405", TIMEOUT, async () => {
    const get = await fetch(`${URL}/health`);
    assert.equal(get.status, 200);
    assert.equal(get.headers.get("content-type"), "application/json");
    assert.equal(get.headers.get("cache-control"), "no-store");
    assert.deepEqual(await get.json(), { status: "ok" });

    const head = await fetch(`${URL}/health/`, { method: "HEAD" });
    assert.equal(head.status, 200);

    const post = await fetch(`${URL}/health`, { method: "POST", body: "x" });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "GET, HEAD");

    assert.equal((await fetch(`${URL}/other`)).status, 404);
  });
});

describe("engine events", () => {
  test("initial_headers and headers change the polling answers, after the cookie option", TIMEOUT, async () => {
    const handshake = await fetch(`${URL}/socket.io/?EIO=4&transport=polling`);
    const [, sid] = /"sid":"([^"]+)"/.exec(await handshake.text());

    assert.deepEqual(handshake.headers.getSetCookie(), [
      `io=${sid}; Path=/; HttpOnly; SameSite=Lax`,
      "io-test=1; Path=/",
    ]);
    assert.equal(handshake.headers.get("x-engine"), "php");

    const post = await fetch(`${URL}/socket.io/?EIO=4&transport=polling&sid=${sid}`, { method: "POST", body: "1" });
    assert.equal(await post.text(), "ok");
    assert.deepEqual(post.headers.getSetCookie(), []);
    assert.equal(post.headers.get("x-engine"), "php");
  });

  test("initial_headers and headers change the WebSocket 101", TIMEOUT, async () => {
    const response = await new Promise((resolve, reject) => {
      const upgrade = request(`${URL}/socket.io/?EIO=4&transport=websocket`, {
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Extensions": "permessage-deflate; client_max_window_bits",
          // A fresh nonce, as RFC 6455 asks.
          "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
        },
      });
      upgrade.on("upgrade", (res, socket) => {
        socket.destroy();
        resolve(res);
      });
      upgrade.on("response", (res) => reject(new Error(`got ${res.statusCode} instead of 101`)));
      upgrade.on("error", reject);
      upgrade.end();
    });

    assert.equal(response.statusCode, 101);
    assert.equal(response.headers["sec-websocket-extensions"], "permessage-deflate");
    assert.deepEqual(response.headers["set-cookie"], ["io-test=1; Path=/"]);
    assert.equal(response.headers["x-engine"], "php");
  });

  test("connection_error reports a refused request", TIMEOUT, async () => {
    const refused = await fetch(`${URL}/socket.io/?EIO=4&transport=carrier-pigeon`);
    assert.equal(refused.status, 400);

    const socket = await connected("websocket");
    assert.deepEqual(await socket.emitWithAck("last-connection-error"), {
      code: 0,
      message: "Transport unknown",
      transport: "carrier-pigeon",
    });
  });
});

for (const mode of Object.keys(MODES)) {
  describe(`${mode}`, () => {
    test("connects with a socket id distinct from the Engine.IO id", TIMEOUT, async () => {
      const socket = await connected(mode);

      assert.match(socket.id, /^[0-9a-f]{24}$/);
      assert.notEqual(socket.id, socket.io.engine.id);
    });

    if (mode === "upgrade") {
      test("upgrades from HTTP long-polling to WebSocket", TIMEOUT, async () => {
        const socket = client(mode);
        assert.equal(socket.io.engine.transport.name, "polling");

        await next(socket.io.engine, "upgrade");

        assert.equal(socket.io.engine.transport.name, "websocket");
        assert.deepEqual(await socket.emitWithAck("echo", "after upgrade"), "after upgrade");
      });
    }

    test("an engine middleware refuses a request, or marks the one it lets through", TIMEOUT, async () => {
      const blocked = client(mode, "/", { query: { blocked: "1" } });
      const [error] = await next(blocked, "connect_error");
      assert.ok(error instanceof Error);

      const socket = await connected(mode);
      assert.deepEqual(await socket.emitWithAck("engine-state"), {
        attributes: { checkedBy: "engine middleware" },
        protocol: 4,
        sameRequest: true,
      });
    });

    test("receives a middleware refusal with its data", TIMEOUT, async () => {
      const socket = client(mode, "/", { auth: { token: "refuse" } });

      const [error] = await next(socket, "connect_error");

      assert.equal(error.message, "refused");
      assert.deepEqual(error.data, { reason: "bad token" });
    });

    test("exchanges events with nested JSON", TIMEOUT, async () => {
      const socket = await connected(mode);
      const payload = { a: [1, "2", { b: true, c: null }], d: "é /  " };

      socket.emit("echo", payload, 42);
      const args = await next(socket, "echo");

      assert.deepEqual(args, [payload, 42]);
    });

    test("gets acknowledgements from the server", TIMEOUT, async () => {
      const socket = await connected(mode);

      assert.deepEqual(await socket.emitWithAck("echo", "x", { y: 1 }), "x");
    });

    test("answers acknowledgements asked by the server", TIMEOUT, async () => {
      const socket = await connected(mode);
      socket.on("question", (question, ack) => ack(`answer to: ${question}`));

      socket.emit("ask-me");
      const [answer] = await next(socket, "answer-received");

      assert.equal(answer, "answer to: what is the answer?");
    });

    test("lets the server time out when it gets no acknowledgement", TIMEOUT, async () => {
      const socket = await connected(mode);
      socket.on("silent", () => {});

      socket.emit("ask-me-and-wait");
      const [message] = await next(socket, "timed-out");

      assert.equal(message, "operation has timed out");
    });

    test("times out on the client side", TIMEOUT, async () => {
      const socket = await connected(mode);

      await assert.rejects(socket.timeout(200).emitWithAck("never-answer"), /operation has timed out/);
    });

    test("sends and receives binary data with forceBase64", TIMEOUT, async () => {
      // The client sends binary as base64 text and asks for the same with b64, even over WebSocket.
      const socket = await connected(mode, "/", { forceBase64: true });
      const bytes = Buffer.from([0, 1, 2, 255]);

      const echoed = await socket.emitWithAck("echo", { file: bytes });
      assert.deepEqual(echoed.file, bytes);

      socket.emit("get-binary");
      const [message] = await next(socket, "binary");
      assert.deepEqual(message.file, Buffer.from([0, 1, 2, 255]));
    });

    test("accepts the first WebSocket subprotocol the client offers", TIMEOUT, async () => {
      // The client refuses a 101 without one of the subprotocols it offered.
      const socket = await connected(mode, "/", { protocols: ["chat.v2", "chat.v1"] });

      assert.equal(await socket.emitWithAck("echo", "with a subprotocol"), "with a subprotocol");
      if (socket.io.engine.transport.name === "websocket") {
        assert.equal(socket.io.engine.transport.ws.protocol, "chat.v2");
      }
    });

    test("sends and receives binary data", TIMEOUT, async () => {
      const socket = await connected(mode);
      const bytes = Buffer.from([0, 1, 2, 255]);

      const echoed = await socket.emitWithAck("echo", { file: bytes, list: [bytes, "text"] });

      assert.ok(Buffer.isBuffer(echoed.file));
      assert.deepEqual(echoed.file, bytes);
      assert.deepEqual(echoed.list[0], bytes);
      assert.equal(echoed.list[1], "text");

      socket.emit("get-binary");
      const [message] = await next(socket, "binary");
      assert.deepEqual(message.file, Buffer.from([0, 1, 2, 255]));
      assert.equal(message.name, "bytes.bin");
    });

    test("multiplexes namespaces on one connection", TIMEOUT, async () => {
      const manager = new Manager(URL, { reconnection: false, ...MODES[mode] });
      const main = manager.socket("/");
      const admin = manager.socket("/admin");
      open.add(main);
      open.add(admin);

      const [[name]] = await Promise.all([next(admin, "admin-welcome"), next(main, "connect")]);

      assert.equal(name, "/admin");
      assert.ok(main.connected && admin.connected);
      assert.notEqual(main.id, admin.id);
      assert.equal(Object.keys(manager.nsps).length, 2);
    });

    test("a new_namespace listener put a middleware on /admin", TIMEOUT, async () => {
      const admin = client(mode, "/admin");

      const [checkedBy] = await next(admin, "admin-checked");

      assert.equal(checkedBy, "new_namespace:/admin");
    });

    test("refuses an unknown namespace", TIMEOUT, async () => {
      const socket = client(mode, "/unknown");

      const [error] = await next(socket, "connect_error");

      assert.equal(error.message, "Invalid namespace");
    });

    test("a socket middleware stops an event and the server reports it", TIMEOUT, async () => {
      const socket = await connected(mode);
      const letThrough = record(socket, "let-through");

      const refused = next(socket, "refused");
      socket.emit("forbidden");

      assert.deepEqual(await refused, ["forbidden event"]);
      assert.deepEqual(await socket.emitWithAck("echo", "still fine"), "still fine");
      assert.deepEqual(letThrough, []);
    });

    test("the adapter's create-room event fires when a room gets its first member", TIMEOUT, async () => {
      const socket = await connected(mode);
      const room = `watched:${mode}-${Date.now()}`;

      const created = next(socket, "room-created");
      await socket.emitWithAck("join", room);

      assert.deepEqual(await created, [room]);
    });

    test("packetCreate on the session reports each message written to the client", TIMEOUT, async () => {
      const socket = await connected(mode);

      const said = next(socket, "said");
      socket.emit("say", "hello");
      await said;

      // The listener starts in the connection handler, after the CONNECT answer; the acknowledgement that carries
      // this list is written after it is built.
      assert.deepEqual(await socket.emitWithAck("created"), ['2["said","hello"]']);
    });

    test("the logger option sees the session open, join and upgrade", TIMEOUT, async () => {
      const socket = await connected(mode);
      // The upgrade may already be done by now.
      if (mode === "upgrade" && socket.io.engine.transport.name !== "websocket") {
        await next(socket.io.engine, "upgrade");
      }
      const sid = socket.io.engine.id;

      const lines = await socket.emitWithAck("debug-log");

      const first = mode === "websocket" ? "websocket" : "polling";
      assert.match(lines[0], new RegExp(`^engine: session ${sid} opened over ${first} from `));
      assert.ok(lines.includes(`socket.io:socket: socket ${socket.id} joined / over session ${sid}`));
      assert.equal(lines.includes(`engine:socket: session ${sid} upgraded to websocket`), mode === "upgrade");
    });

    test("lets the server see every event both ways with onAny and onAnyOutgoing", TIMEOUT, async () => {
      const socket = await connected(mode);
      socket.emit("first", 1, { a: true });
      socket.emit("ask-me");
      socket.on("question", (question, ack) => ack("yes"));
      await next(socket, "answer-received");

      const seen = await socket.emitWithAck("seen");

      assert.deepEqual(seen.incoming, [["first", 1, { a: true }], ["ask-me"], ["seen"]]);
      assert.deepEqual(seen.outgoing, [
        ["question", "what is the answer?"],
        ["answer-received", "yes"],
      ]);
    });

    test("collects the acknowledgements of a broadcast", TIMEOUT, async () => {
      const room = `poll-${mode}`;
      const [a, b, asker] = await Promise.all([connected(mode), connected(mode), connected(mode)]);
      await a.emitWithAck("join", room);
      await b.emitWithAck("join", room);
      a.on("vote", (votedRoom, ack) => ack(`a in ${votedRoom}`));
      b.on("vote", (votedRoom, ack) => setTimeout(() => ack(`b in ${votedRoom}`, "ignored"), 50));

      asker.emit("poll-room", room, 2000);
      const [error, votes] = await next(asker, "votes");

      assert.equal(error, null);
      assert.deepEqual(votes, [`a in ${room}`, `b in ${room}`]);
    });

    test("times out a broadcast with the acknowledgements so far", TIMEOUT, async () => {
      const room = `silent-poll-${mode}`;
      const [a, b, asker] = await Promise.all([connected(mode), connected(mode), connected(mode)]);
      await a.emitWithAck("join", room);
      await b.emitWithAck("join", room);
      a.on("vote", (votedRoom, ack) => ack("a"));
      b.on("vote", () => {});

      asker.emit("poll-room", room, 300);
      const [error, votes] = await next(asker, "votes");

      assert.equal(error, "operation has timed out");
      assert.deepEqual(votes, ["a"]);
    });

    test("broadcasts to rooms, to everyone else, and except rooms", TIMEOUT, async () => {
      const room = `room-${mode}`;
      const a = await connected(mode);
      const b = await connected(mode);
      assert.deepEqual(await a.emitWithAck("join", room), [a.id, room]);
      const aRoom = record(a, "room-message");
      const bRoom = record(b, "room-message");
      const aBroadcast = record(a, "broadcast-message");
      const aExcept = record(a, "except-message");

      b.emit("to-room", room, "to the room");
      a.emit("broadcast", "to everyone else");
      const [[toB]] = await Promise.all([next(b, "broadcast-message"), next(a, "room-message")]);
      b.emit("everyone-except", room, "not to the room");
      await next(b, "except-message");
      await sleep(200);

      assert.deepEqual(aRoom, [["to the room"]]);
      assert.deepEqual(bRoom, []);
      assert.equal(toB, "to everyone else");
      assert.deepEqual(aBroadcast, []);
      assert.deepEqual(aExcept, []);
    });

    test("is disconnected by the server", TIMEOUT, async () => {
      const socket = await connected(mode);

      socket.emit("disconnect-me");
      const [reason] = await next(socket, "disconnect");

      assert.equal(reason, "io server disconnect");
    });

    test("disconnects, and the server sees why", TIMEOUT, async () => {
      const watcher = await connected(mode);
      const socket = await connected(mode);
      const id = socket.id;
      const left = new Promise((resolve) => {
        watcher.on("left", (leftId, reason) => leftId === id && resolve(reason));
      });

      socket.disconnect();

      assert.equal(await left, "client namespace disconnect");
    });
  });
}
