// =============================================================================
// HYDRA-UMC MQTT BROKER - MQTT 3.1.1 Broker over plain TCP: src/server.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
//
// Lightweight, asynchronous pub/sub bridge between the HYDRA-UMC ecosystem
// and external IoT devices, dashboards and home-automation systems (see
// this project's own README.md for the full rationale). Aedes does the
// actual MQTT protocol work (CONNECT/PUBLISH/SUBSCRIBE framing, QoS,
// retained messages, will messages); this file is intentionally thin -
// just the TCP transport Aedes needs plus process-level logging. Topic
// bridging to/from HYDRA-UMC-SERVER's own WebSocket state (hydra/swarm/...
// as sketched in the README) lands once that wiring is defined - this
// entry point proves the broker itself starts and accepts real clients,
// verified by tests/server.test.ts using a real MQTT client library
// (not a mock) over a real TCP socket.
//
// buildBroker() is exported so tests can start a real broker on an
// ephemeral/test port and connect real MQTT clients against it.
// =============================================================================

import { createServer, type Server } from "node:net";
import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { createServer as createTlsServer, type Server as TlsServer } from "node:tls";
import { readFileSync } from "node:fs";
import { Duplex } from "node:stream";
import { Aedes, type Client, type AedesPublishPacket } from "aedes";
import { WebSocketServer, type WebSocket } from "ws";
import { guardServer } from "./hostGuard.js";
import { readPackageVersion } from "./version.js";
import { type AclRule, isPublishAllowed, isSubscribeAllowed, parseAclConfig } from "./acl.js";
import {
  type BrokerCredential,
  authenticatedPrefixAsync,
  parseCredentialsConfig,
} from "./auth.js";
import { DEFAULT_PRODUCTION_RETAINED_TTL_MS, isProduction, openStartWarnings, productionProblems, transportProblems, transportWarnings, safeLogId } from "./security.js";
import { MetricsRegistry } from "./metrics.js";
import { BridgeDiscovery, DiscoveryConfigError, loadBonjourPublisher, mdnsServices, parseDiscoveryEnv, startMdns } from "./discovery.js";
import { type CommandEnvelopeOptions, commandEnvelopeProblem, isCommandTopic, isExpiredAbort, validateCommandEnvelopeOptions } from "./commands.js";
import { resolveServicePort } from "./portConfig.js";
import { DEFAULT_MAX_PACKET_BYTES, PACKET_OVERHEAD_BYTES, limitPacketSize } from "./packetLimit.js";
import { DEFAULT_LOGIN_MAX_FAILURES, LoginThrottle } from "./loginThrottle.js";
import { RetainedStore } from "./retainedStore.js";

// the state in force of a global stop: it is published once, and a bridge that starts days later still has to hear it
const DEFAULT_RETAINED_TTL_KEEP: readonly string[] = ["hydra/swarm/safety/"];

// 1883 is the IANA-registered plain-MQTT port (8883 is the TLS variant) -
// kept as the default here so any off-the-shelf MQTT client (mosquitto_sub,
// Home Assistant, MQTT Explorer, ...) can point at this broker with zero
// configuration during local development.
// HYDRA_UMC_BROKER_PORT is the variable of this service; the shared PORT still works, with a warning.
const RESOLVED_PORT = resolveServicePort(process.env, "HYDRA_UMC_BROKER_PORT", 1883);
if (RESOLVED_PORT.warning) console.warn(`[HYDRA-UMC-MQTT-BROKER] ${RESOLVED_PORT.warning}`);
const DEFAULT_PORT = RESOLVED_PORT.port;

// 8083 is the de facto convention for plain (non-TLS) MQTT-over-WebSocket
// among real brokers (e.g. EMQX's own default) - picked so a browser-based
// client pointed at this broker with zero configuration lands on the same
// port a real operator would already expect.
const DEFAULT_WS_PORT = 8083;

// 8883 is the IANA-registered port of MQTT over TLS.
const DEFAULT_TLS_PORT = 8883;

// A dedicated metrics port (distinct from both MQTT listeners above) so a
// Prometheus scrape target never shares a port with real MQTT traffic -
// 9883 keeps the same "883" family as 1883/8083 for this broker while
// staying clear of node_exporter's own 9100 default and other common
// exporters.
const DEFAULT_METRICS_PORT = 9883;

export interface BuildBrokerOptions {
  /** Real, verifiable per-client-ID-prefix topic ACL (see acl.ts). Omitted
   * (the default) means every existing behavior is unchanged - fully open,
   * exactly as before this option existed. */
  acl?: AclRule[];
  /** Real payload size cap in bytes, enforced on PUBLISH. Omitted (the
   * default) means unlimited, exactly as before this option existed. */
  maxPayloadBytes?: number;
  /** The largest MQTT packet a connection may announce, checked before it is buffered and before the login. Omitted: 1 MiB, or more when `maxPayloadBytes` asks for it; 0 switches the check off. */
  maxPacketBytes?: number;
  /** Failed logins of one address and user name before they are paused (the pause doubles up to one minute). Omitted: 10; 0 switches the pause off. */
  loginMaxFailures?: number;
  /** A file that keeps the retained messages of the topics that never expire (`retainedTtlKeep`, the safety topics) across a restart. Omitted keeps them in memory only. */
  retainedStateFile?: string;
  /** Opt-in MQTT CONNECT credentials. When supplied, a client must provide
   * one matching username/password pair before any ACL is evaluated. */
  credentials?: BrokerCredential[];
  /** opt-in real expiry for retained messages. Aedes retains a
   * PUBLISH with `retain: true` indefinitely by default, with no concept
   * of "this state is too old to still hand to a new subscriber" - a
   * bridge/tool that died mid-session with a stale command retained
   * would keep replaying that exact command to every future subscriber
   * forever. already defends the CLIENT side of this (a bridge must
   * never blindly trust a retained replay as a live command); this is
   * the complementary broker-side policy - a retained message older than
   * `retainedTtlMs` is actively cleared (a real empty-payload retained
   * PUBLISH, the standard MQTT way to clear one) instead of living on
   * forever. Omitted (the default) means unlimited retained lifetime,
   * exactly as before this option existed. */
  retainedTtlMs?: number;
  /** Topic prefixes whose retained message never expires: it is the state in force, and whoever connects later has to receive it. Omitted keeps the safety topics
   * (`hydra/swarm/safety/`), so that a global stop is not forgotten; `[]` expires every topic. */
  retainedTtlKeep?: string[];
  /** Only the retained messages of the command topics (`.../cmd/...`) expire: the state, the availability and the settings are published once and have to stay. A production start that sets no TTL of its own turns this on. */
  retainedTtlCommandsOnly?: boolean;
  /** Accept a retained PUBLISH on a command topic. Off by default: a retained command is handed again to every bridge at each reconnect. */
  allowRetainedCommands?: boolean;
  /** Opt-in cap on the number of topics that may hold a retained message. A retained PUBLISH on a topic that holds none yet is refused once the cap is reached; a new value for a topic that already holds one, and a clearing (empty) message, are always accepted. Omitted (the default) means no cap, exactly as before this option existed. */
  retainedMaxTopics?: number;
  /** Opt-in: a PUBLISH to `hydra/bridges/<name>/cmd/job` must carry the envelope of a signed command (`issued_at_ms`, `expires_in_ms`, a 64-digit `signature`), must be current (an expired ABORT excepted, which is logged) and must not be retained, or it is refused before any bridge sees it. The broker does not check the signature (the key is shared by the sender and the bridge only; the bridge does), it only stops what is unsigned, expired, future-dated, too long-lived or retained. Omitted (the default) leaves the command topics as they were; `{}` turns it on with the default limits. */
  commandEnvelope?: CommandEnvelopeOptions;
  /** Opt-in MQTT-over-WebSocket listener, alongside the existing plain-TCP
   * one - this
   * README's own "Websockets Support" feature was listed as "planned -
   * not implemented" with no WS dependency in package.json at all. Wraps
   * the SAME broker instance in a real HTTP+WS listener without touching
   * the existing protocol logic - see `wsToDuplex()`'s own comment for a
   * real, reproducible Aedes/Node hang this had to work around first.
   * Omitted (the default) starts no WS listener at all, unchanged from
   * before this option existed - `true` uses `DEFAULT_WS_PORT`, a number
   * picks the port explicitly. */
  wsPort?: number | true;
  /** Opt-in Prometheus-format metrics HTTP listener, serving `GET /metrics`
   * with real connected-client, message, and byte-in/out counters (see
   * metrics.ts). A separate listener rather than a route on the WS/MQTT
   * HTTP server above so metrics scraping never shares a port with real
   * MQTT-over-WS traffic. Omitted (the default) starts no metrics listener
   * at all, unchanged from before this option existed - `true` uses
   * `DEFAULT_METRICS_PORT`, a number picks the port explicitly. */
  metricsPort?: number | true;
  /** Opt-in TLS for the MQTT listener (`tlsPort`, default 8883) and, when `wssPort` is set, for MQTT over WebSocket. PEM contents; `ca` plus `requireClientCert` turn it into mutual TLS. The plain listeners stay as they are: bind them to 127.0.0.1 or do not publish their ports when TLS is the only door. */
  tls?: {
    cert: string | Buffer;
    key: string | Buffer;
    ca?: string | Buffer;
    requireClientCert?: boolean;
    /** Opt-in: a client that presents a verified certificate is identified by the CN of its subject, and the ACL is evaluated against that CN (the client ID it declares must start with it) - no password needed. Needs `ca` and `requireClientCert`. A client without a certificate still has to use `credentials`, when there are any, and is refused otherwise. Omitted (the default) leaves the identity to the credentials as before. */
    certIdentity?: boolean;
  };
  /** TLS MQTT port. Only used when `tls` is set. Omitted means 8883. */
  tlsPort?: number;
  /** MQTT-over-WebSocket-over-TLS port. Only used when `tls` is set; omitted starts no WSS listener. */
  wssPort?: number;
  /** Browser origins allowed to open an MQTT-over-WebSocket connection. Omitted allows any origin; clients that send no Origin header (not browsers) are always allowed. */
  wsAllowedOrigins?: string[];
  /** The address the MQTT (TCP and WebSocket) listeners bind to. Omitted means every interface (0.0.0.0), as before; a deployment that only talks to local services sets 127.0.0.1. */
  host?: string;
  /** The address of the metrics listener. Omitted means the same as `host`. */
  metricsHost?: string;
  /** Opt-in Home Assistant discovery of the machine bridges: the first time a bridge publishes on `hydra/bridges/<name>/health` the broker publishes, retained, the configs that make Home Assistant list it, under `discoveryPrefix`. Omitted (the default) publishes nothing of the kind. */
  homeAssistant?: { discoveryPrefix: string };
  /** Opt-in mDNS announcement (`_mqtt._tcp` and the listeners that exist), started by `main()` once the listeners are up. Omitted (the default) announces nothing. */
  mdns?: { name: string };
  /** Milliseconds a new connection may wait before sending CONNECT; after that it is closed. Omitted keeps Aedes's own 30000. */
  connectTimeoutMs?: number;
  /** The largest keep-alive (seconds) a client may ask for; a client that asks for more, or for none, is refused. Omitted accepts any keep-alive, as before. */
  keepaliveLimitSeconds?: number;
  /** How many packets a connection may queue before its CONNECT is processed. Omitted keeps Aedes's own 42. */
  queueLimit?: number;
}

// Adapts one `ws` connection into the real Duplex stream `broker.handle()`
// already accepts from a plain-TCP `net.Socket`. Deliberately NOT `ws`'s
// own `createWebSocketStream()` helper: a real, reproducible bug was
// found against it here - a caller (e.g. mqtt.js's own Node-side
// MQTT-over-WS client, unlike its browser build) that writes one MQTT
// packet as many small successive WS messages made Aedes's own internal
// read-batching (`nextBatch` in aedes/lib/client.js) stop re-triggering
// reads after the first tiny chunk, hanging the CONNECT handshake
// forever with no error on either side - reproduced with `ws`'s own
// helper AND with an equivalent hand-rolled Duplex, so it isn't specific
// to one implementation. Coalescing every WS message that arrives within
// the same event-loop turn into ONE `push()` (via `setImmediate`, so a
// real multi-frame packet is joined back into a single chunk before
// Aedes ever sees it) sidesteps the hang entirely - proven against a
// real client over a real socket in tests/ws-broker.test.ts, not just in
// isolation.
function wsToDuplex(socket: WebSocket): Duplex {
  const duplex = new Duplex({
    read() {
      // No pull-based fetch needed - `message` below pushes eagerly.
    },
    write(chunk, _encoding, callback) {
      socket.send(chunk, callback);
    },
    // Aedes closes a client it rejects (protocol error, failed login, ACL,
    // keep-alive) by destroying this stream; the WebSocket underneath has to
    // go with it or it stays open as a zombie connection.
    final(callback) {
      socket.close();
      callback();
    },
    destroy(error, callback) {
      pending = [];
      if (socket.readyState !== socket.CLOSED) socket.terminate();
      callback(error);
    },
  });

  let pending: Buffer[] = [];
  let flushScheduled = false;
  let ended = false;
  const flush = () => {
    flushScheduled = false;
    if (ended || duplex.destroyed || pending.length === 0) return;
    const batch = pending;
    pending = [];
    duplex.push(Buffer.concat(batch));
  };
  socket.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
    pending.push(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
    if (!flushScheduled) {
      flushScheduled = true;
      setImmediate(flush);
    }
  });
  socket.on("close", () => {
    // Hand over what is still buffered (it may hold a DISCONNECT, which
    // decides whether the will message is sent) before signalling the end.
    flush();
    ended = true;
    duplex.push(null);
  });
  socket.on("error", (err) => duplex.destroy(err));

  return duplex;
}

/**
 * The CN of the verified client certificate behind an Aedes client, or null when the connection has none (plain TCP, plain WebSocket,
 * a TLS client without a certificate). Only a certificate the TLS layer accepted counts.
 */
function verifiedCertificateSubject(client: Client | null | undefined): string | null {
  const conn = (client as unknown as { conn?: { getPeerCertificate?: unknown; peerSocket?: unknown } } | null | undefined)?.conn;
  const socket = (typeof conn?.getPeerCertificate === "function" ? conn : conn?.peerSocket) as
    | { authorized?: boolean; getPeerCertificate?: () => { subject?: { CN?: string | string[] } } }
    | undefined;
  if (!socket || socket.authorized !== true || typeof socket.getPeerCertificate !== "function") return null;
  const common = socket.getPeerCertificate()?.subject?.CN;
  const name = Array.isArray(common) ? common[0] : common;
  return typeof name === "string" && name.length > 0 ? name : null;
}

/** Whether `origin` may open an MQTT-over-WebSocket connection. */
function originAllowed(origin: string | undefined, allowed: string[] | undefined): boolean {
  if (!allowed || allowed.length === 0) return true;
  if (!origin) return true; // not a browser
  return allowed.includes(origin);
}

export async function buildBroker(
  port: number = DEFAULT_PORT,
  options: BuildBrokerOptions = {},
): Promise<{
  broker: Aedes;
  server: Server;
  wsServer?: HttpServer;
  metricsServer?: HttpServer;
  tlsServer?: TlsServer;
  wssServer?: HttpServer;
  metrics: MetricsRegistry;
}> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError("port must be an integer from 0 to 65535");
  }
  if (
    options.maxPayloadBytes !== undefined &&
    (!Number.isSafeInteger(options.maxPayloadBytes) || options.maxPayloadBytes <= 0)
  ) {
    throw new RangeError("maxPayloadBytes must be a positive safe integer");
  }
  const wsPort = options.wsPort === true ? DEFAULT_WS_PORT : options.wsPort;
  if (wsPort !== undefined && (!Number.isInteger(wsPort) || wsPort < 0 || wsPort > 65535)) {
    throw new RangeError("wsPort must be an integer from 0 to 65535");
  }
  const metricsPort = options.metricsPort === true ? DEFAULT_METRICS_PORT : options.metricsPort;
  if (
    metricsPort !== undefined &&
    (!Number.isInteger(metricsPort) || metricsPort < 0 || metricsPort > 65535)
  ) {
    throw new RangeError("metricsPort must be an integer from 0 to 65535");
  }
  if (
    options.retainedTtlMs !== undefined &&
    (!Number.isSafeInteger(options.retainedTtlMs) || options.retainedTtlMs <= 0)
  ) {
    throw new RangeError("retainedTtlMs must be a positive safe integer");
  }
  if (
    options.retainedMaxTopics !== undefined &&
    (!Number.isSafeInteger(options.retainedMaxTopics) || options.retainedMaxTopics <= 0)
  ) {
    throw new RangeError("retainedMaxTopics must be a positive safe integer");
  }
  for (const [name, value] of [
    ["maxPacketBytes", options.maxPacketBytes],
    ["loginMaxFailures", options.loginMaxFailures],
  ] as const) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new RangeError(`${name} must be a whole number, 0 or more`);
    }
  }
  if (options.commandEnvelope !== undefined) validateCommandEnvelopeOptions(options.commandEnvelope);
  for (const [name, value] of [
    ["connectTimeoutMs", options.connectTimeoutMs],
    ["keepaliveLimitSeconds", options.keepaliveLimitSeconds],
    ["queueLimit", options.queueLimit],
  ] as const) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) {
      throw new RangeError(`${name} must be a positive safe integer`);
    }
  }
  if (options.tls?.certIdentity && (!options.tls.ca || options.tls.requireClientCert !== true)) {
    throw new RangeError("tls.certIdentity needs tls.ca and tls.requireClientCert");
  }
  // Real counters, always maintained regardless of whether `metricsPort` is
  // set - a caller can read `metrics.snapshot()` directly (as tests below
  // do) even with no HTTP listener running.
  const metrics = new MetricsRegistry();
  // The topics that hold a retained message right now (kept for the cap and the gauge).
  const retainedTopics = new Set<string>();
  metrics.setRetainedTopicsSource(() => retainedTopics.size);
  const hasPayload = (packet: { payload?: unknown }): boolean =>
    Buffer.isBuffer(packet.payload) ? packet.payload.length > 0 : Buffer.byteLength(String(packet.payload ?? "")) > 0;
  // maxClientsIdLength: MQTT 3.1 caps a client ID at 23 characters and Aedes enforces
  // that for protocol level 3, which would refuse the bridges' longer IDs.
  const broker = new Aedes({
    id: "hydra-umc-mqtt-broker",
    maxClientsIdLength: 128,
    ...(options.connectTimeoutMs !== undefined ? { connectTimeout: options.connectTimeoutMs } : {}),
    ...(options.keepaliveLimitSeconds !== undefined ? { keepaliveLimit: options.keepaliveLimitSeconds } : {}),
    ...(options.queueLimit !== undefined ? { queueLimit: options.queueLimit } : {}),
  });
  const host = options.host ?? "0.0.0.0";
  const metricsHost = options.metricsHost ?? host;
  // The verified principal of each authenticated client (the prefix of the credential it proved). The ACL is evaluated against it, not against the client ID the client chose.
  const principals = new WeakMap<object, string>();
  const aclIdentity = (client: Client | null | undefined): string => (client ? principals.get(client) ?? client.id ?? "" : "");
  // Aedes 1.x moved persistence/mqemitter setup into an explicit async
  // listen() step (a real, undocumented-in-the-original-scaffold change
  // from the 0.x factory-function API) - skipping it left the broker's
  // `this.persistence` unset, so every real CONNECT silently hung until
  // the client's own connack timeout fired. Found via a real client
  // connecting and timing out in this project's own tests, not by
  // inspection.
  await broker.listen();

  const maxPacketBytes = options.maxPacketBytes ?? Math.max(DEFAULT_MAX_PACKET_BYTES, (options.maxPayloadBytes ?? 0) + PACKET_OVERHEAD_BYTES);
  const handle = (stream: Duplex): void => {
    if (maxPacketBytes > 0) {
      limitPacketSize(stream, maxPacketBytes, () => console.warn(`[HYDRA-UMC-MQTT-BROKER] a connection announced a packet over ${maxPacketBytes} bytes and was closed`));
    }
    broker.handle(stream as Parameters<Aedes["handle"]>[0]);
  };
  const throttle = options.loginMaxFailures === 0 ? undefined : new LoginThrottle(options.loginMaxFailures ?? DEFAULT_LOGIN_MAX_FAILURES);

  const certIdentity = options.tls?.certIdentity === true;
  if (options.credentials || certIdentity) {
    const credentials = options.credentials ?? [];
    broker.authenticate = (client, username, password, callback) => {
      const reject = () => {
        // MQTT 3.1.1 CONNACK code 4: bad username or password. Aedes requires
        // this property to reject CONNECT without accepting a usable session.
        const error = Object.assign(new Error("MQTT authentication failed"), { returnCode: 4 as const });
        callback(error, false);
      };
      if (certIdentity) {
        const subject = verifiedCertificateSubject(client);
        if (subject !== null) {
          // the client ID must start with the certificate's own name, as a credential's prefix is bound to its ID
          if (client?.id.startsWith(subject)) {
            principals.set(client, subject);
            callback(null, true);
          } else {
            reject();
          }
          return;
        }
      }
      // client.id is already populated from the real CONNECT
      // packet at this point (Aedes parses it before calling authenticate)
      // - binding it here is what stops a validly-authenticated, low-
      // privilege user from simply declaring a different, privileged
      // client ID to pass src/acl.ts's own prefix-based rules.
      // The password check of a hashed credential runs in the thread pool, not on the event loop.
      const conn = (client as unknown as { conn?: { remoteAddress?: string; peerSocket?: { remoteAddress?: string } } } | undefined)?.conn;
      const key = `${conn?.remoteAddress ?? conn?.peerSocket?.remoteAddress ?? ""}|${username ?? ""}`;
      if (throttle?.blocked(key)) {
        metrics.authFailed();
        reject();
        return;
      }
      authenticatedPrefixAsync(credentials, username, password, client?.id).then(
        (principal) => {
          if (principal === null) {
            metrics.authFailed();
            throttle?.failed(key);
          } else {
            throttle?.succeeded(key);
          }
          if (principal !== null) {
            if (client) principals.set(client, principal);
            callback(null, true);
          } else {
            reject();
          }
        },
        () => reject(),
      );
    };
  }

  // Real, opt-in enforcement - both hooks are left at Aedes's own default
  // (allow everything) unless the caller explicitly provides `acl` and/or
  // `maxPayloadBytes`, so every pre-existing test/behavior against
  // buildBroker(port) with no options is untouched.
  // Always set: it replaces Aedes's own hook, so it has to keep that hook's refusal of `$SYS/`.
  {
    broker.authorizePublish = (client, packet, callback) => {
      // Aedes acts on what arrives under `$SYS/<id>/new/clients`: a client that could publish there could disconnect another one.
      if (packet.topic.startsWith("$SYS/")) {
        callback(new Error("$SYS/ topic is reserved"));
        return;
      }
      if (!options.allowRetainedCommands && packet.retain === true && hasPayload(packet) && isCommandTopic(packet.topic)) {
        console.warn(`[HYDRA-UMC-MQTT-BROKER] retained command on '${safeLogId(packet.topic)}' refused: it would be replayed at every reconnect`);
        callback(new Error("a command must not be retained"));
        return;
      }
      if (options.maxPayloadBytes !== undefined) {
        const payloadLength = Buffer.isBuffer(packet.payload)
          ? packet.payload.length
          : Buffer.byteLength(String(packet.payload ?? ""));
        if (payloadLength > options.maxPayloadBytes) {
          callback(new Error(`payload too large: ${payloadLength} bytes exceeds limit of ${options.maxPayloadBytes}`));
          return;
        }
      }
      if (options.acl) {
        const clientId = aclIdentity(client);
        if (!isPublishAllowed(options.acl, clientId, packet.topic)) {
          metrics.aclDenied();
          callback(new Error(`ACL: publish to '${packet.topic}' denied for client '${clientId || "(unknown)"}'`));
          return;
        }
      }
      if (options.commandEnvelope) {
        const now = Date.now();
        const problem = commandEnvelopeProblem(packet.topic, packet.retain === true, packet.payload, now, options.commandEnvelope);
        if (problem !== null) {
          console.warn(`[HYDRA-UMC-MQTT-BROKER] command on '${safeLogId(packet.topic)}' refused: ${problem}`);
          callback(new Error(`command refused: ${problem}`));
          return;
        }
        if (isExpiredAbort(packet.topic, packet.payload, now)) {
          console.warn(`[HYDRA-UMC-MQTT-BROKER] AUDIT expired ABORT on '${safeLogId(packet.topic)}' passed on to the bridge, which checks its signature`);
        }
      }
      if (
        options.retainedMaxTopics !== undefined &&
        packet.retain === true &&
        hasPayload(packet) &&
        !retainedTopics.has(packet.topic) &&
        retainedTopics.size >= options.retainedMaxTopics
      ) {
        console.warn(`[HYDRA-UMC-MQTT-BROKER] retained message on '${safeLogId(packet.topic)}' refused: ${options.retainedMaxTopics} topics already hold one`);
        callback(new Error(`retained limit: ${options.retainedMaxTopics} topics already hold a retained message`));
        return;
      }
      callback(null);
    };
  }

  if (options.acl) {
    const rules = options.acl;
    broker.authorizeSubscribe = (client, subscription, callback) => {
      if (isSubscribeAllowed(rules, aclIdentity(client), subscription.topic ?? "")) {
        callback(null, subscription);
        return;
      }
      metrics.aclDenied();
      // Silently deny (grant nothing for this filter) rather than erroring
      // the whole SUBSCRIBE - matches how a real multi-topic SUBSCRIBE can
      // partially succeed, one topic filter at a time.
      callback(null, null);
    };
  }

  const server = createServer(handle);
  // Real per-connection byte counts, straight from Node's own `net.Socket`
  // (`bytesRead`/`bytesWritten`) - counts actual wire traffic for the
  // plain-TCP listener, independent of MQTT-level payload sizes.
  server.on("connection", (socket) => metrics.trackSocket(socket));

  // Aedes emits these on its own event bus (not Node's `EventEmitter` types
  // from `net`), useful here purely as startup-visible proof the broker is
  // live and reacting to real client traffic, not just that the TCP socket
  // is open.
  broker.on("client", (client: Client) => {
    console.log(`[HYDRA-UMC-MQTT-BROKER] client connected: ${safeLogId(client?.id ?? "(unknown)")}`);
    metrics.clientConnected();
  });

  broker.on("clientDisconnect", (client: Client) => {
    console.log(`[HYDRA-UMC-MQTT-BROKER] client disconnected: ${safeLogId(client?.id ?? "(unknown)")}`);
    metrics.clientDisconnected();
  });

  broker.on("publish", (packet: AedesPublishPacket, client: Client | null) => {
    // client is null for messages the broker itself publishes (e.g. internal
    // $SYS topics, or this broker's own retained-TTL expiry below) - only
    // log/count real client traffic to keep this readable and the metric
    // meaningful.
    if (client) {
      console.log(`[HYDRA-UMC-MQTT-BROKER] ${safeLogId(client.id)} -> ${safeLogId(packet.topic)}`);
      metrics.messagePublished();
    }
  });

  broker.on("publish", (packet: AedesPublishPacket) => {
    if (!packet.retain) return;
    if (hasPayload(packet)) retainedTopics.add(packet.topic);
    else retainedTopics.delete(packet.topic);
  });

  if (options.retainedStateFile) {
    const store = new RetainedStore(options.retainedStateFile, (message) => console.error(`[HYDRA-UMC-MQTT-BROKER] ${message}`));
    const keep = options.retainedTtlKeep ?? DEFAULT_RETAINED_TTL_KEEP;
    const kept = (topic: string): boolean => keep.some((prefix) => topic.startsWith(prefix));
    const persistence = (broker as unknown as { persistence: { storeRetained(packet: unknown): Promise<void> } }).persistence;
    for (const message of store.entries()) {
      if (!kept(message.topic)) continue;
      await persistence.storeRetained({ cmd: "publish", ...message, retain: true, dup: false });
      retainedTopics.add(message.topic);
    }
    broker.on("publish", (packet: AedesPublishPacket) => {
      if (packet.retain && kept(packet.topic)) {
        store.set(packet.topic, Buffer.isBuffer(packet.payload) ? packet.payload : Buffer.from(String(packet.payload ?? "")), packet.qos);
      }
    });
  }

  if (options.retainedTtlMs !== undefined) {
    const ttl = options.retainedTtlMs;
    const keep = options.retainedTtlKeep ?? DEFAULT_RETAINED_TTL_KEEP;
    // Real per-topic "when was this retained state last (re)set" clock -
    // Aedes's own persistence layer tracks retained payloads but not
    // their age, so this is the smallest real addition needed rather
    // than reaching into that layer's own undocumented internals.
    const retainedSetAt = new Map<string, number>();
    broker.on("publish", (packet: AedesPublishPacket, client: Client | null) => {
      if (!packet.retain) return;
      const hasPayload = Buffer.isBuffer(packet.payload)
        ? packet.payload.length > 0
        : Buffer.byteLength(String(packet.payload ?? "")) > 0;
      if (hasPayload) {
        // A real client set/refreshed retained state - restart its clock.
        // The broker's OWN clearing publish below also has client===null
        // and an empty payload, so it can never re-arm an entry it just
        // expired.
        const expires = options.retainedTtlCommandsOnly ? isCommandTopic(packet.topic) : !keep.some((prefix) => packet.topic.startsWith(prefix));
        if (client && expires) retainedSetAt.set(packet.topic, Date.now());
      } else {
        // Cleared (by a real client, or by this same sweep) - nothing
        // left to expire.
        retainedSetAt.delete(packet.topic);
      }
    });
    const sweep = setInterval(() => {
      const now = Date.now();
      for (const [topic, setAt] of retainedSetAt) {
        if (now - setAt < ttl) continue;
        retainedSetAt.delete(topic);
        retainedTopics.delete(topic);
        metrics.retainedExpired();
        // Dropped straight from the persistence layer. Publishing an empty
        // retained message instead would also be delivered to live
        // subscribers, and a bridge would read that empty message as a fresh
        // command.
        (broker as unknown as { persistence: { storeRetained(packet: unknown): Promise<void> } }).persistence
          .storeRetained({ cmd: "publish", topic, payload: Buffer.alloc(0), qos: 0, retain: true, dup: false })
          .then(
            () => console.log(`[HYDRA-UMC-MQTT-BROKER] expired retained message on '${safeLogId(topic)}' (older than ${ttl}ms)`),
            (err: Error) => console.error(`[HYDRA-UMC-MQTT-BROKER] failed to expire retained message on '${safeLogId(topic)}': ${err.message}`),
          );
      }
      // A sweep interval longer than the TTL itself would let a message
      // outlive its own limit by up to (interval - ttl) before this ever
      // notices it - capping at `ttl` keeps the worst-case delay bounded
      // by the TTL, never by an unrelated fixed cadence.
    }, Math.min(ttl, 30_000));
    sweep.unref();
    broker.on("closed", () => clearInterval(sweep));
  }

  if (options.homeAssistant) {
    const discovery = new BridgeDiscovery(options.homeAssistant.discoveryPrefix, (message) => {
      broker.publish(
        { cmd: "publish", topic: message.topic, payload: Buffer.from(message.payload, "utf8"), qos: 1, retain: true, dup: false },
        (err?: Error) => {
          if (err) console.error(`[HYDRA-UMC-MQTT-BROKER] Home Assistant config on '${safeLogId(message.topic)}' failed: ${err.message}`);
        },
      );
    });
    broker.on("publish", (packet: AedesPublishPacket, client: Client | null) => {
      if (client && discovery.onPublish(packet.topic, packet.payload)) {
        console.log(`[HYDRA-UMC-MQTT-BROKER] announced '${safeLogId(packet.topic)}' to Home Assistant`);
      }
    });
  }

  // One WebSocket front for the plain and the TLS HTTP listeners.
  function attachWebSocket(httpServer: HttpServer): void {
    const wsSocketServer = new WebSocketServer({
      server: httpServer,
      // A frame bigger than the payload cap can never be a valid packet; without a
      // cap `ws` accepts 100 MiB frames.
      ...(options.maxPayloadBytes !== undefined ? { maxPayload: options.maxPayloadBytes + 65536 } : {}),
      verifyClient: (info: { origin: string }) => originAllowed(info.origin || undefined, options.wsAllowedOrigins),
    });
    wsSocketServer.on("connection", (socket, request) => {
      const stream = wsToDuplex(socket);
      // the TLS socket under a secure WebSocket, for the certificate identity
      (stream as unknown as { peerSocket: unknown }).peerSocket = request.socket;
      // A WS transport error (client vanished mid-frame, a malformed
      // frame) would otherwise crash the process as an unhandled 'error'
      // on the wrapped Duplex - the broker.on("client"/"clientDisconnect")
      // logging above already covers a WS client exactly like a TCP one,
      // since those are real Aedes-level events, not transport-level.
      stream.on("error", () => undefined);
      handle(stream);
    });
  }

  server.listen(port, host);

  let wsServer: HttpServer | undefined;
  if (wsPort !== undefined) {
    // Wraps the SAME broker instance in a real HTTP+WS listener -
    // authentication/ACL/payload-limit hooks set above on `broker` apply
    // to a WS-connected client exactly as they do to a TCP one, since
    // Aedes itself (not the transport) is what evaluates them.
    // `createWebSocketStream()` adapts a `ws` connection into a real
    // Duplex stream, the same shape `broker.handle()` already accepts
    // from the plain-TCP `net.Socket` above.
    wsServer = createHttpServer();
    // Same real byte-counting as the plain-TCP listener above - the raw
    // socket underneath a WS upgrade is still a real `net.Socket` with its
    // own `bytesRead`/`bytesWritten`.
    wsServer.on("connection", (socket) => metrics.trackSocket(socket));
    attachWebSocket(wsServer);
    wsServer.listen(wsPort, host);
  }

  let tlsServer: TlsServer | undefined;
  let wssServer: HttpServer | undefined;
  if (options.tls) {
    const tlsOptions = {
      cert: options.tls.cert,
      key: options.tls.key,
      ca: options.tls.ca,
      requestCert: options.tls.requireClientCert === true,
      rejectUnauthorized: options.tls.requireClientCert === true,
    };
    tlsServer = createTlsServer(tlsOptions, handle);
    tlsServer.on("secureConnection", (socket) => metrics.trackSocket(socket));
    tlsServer.listen(options.tlsPort ?? DEFAULT_TLS_PORT, host);
    if (options.wssPort !== undefined) {
      wssServer = createHttpsServer(tlsOptions);
      wssServer.on("secureConnection", (socket) => metrics.trackSocket(socket));
      attachWebSocket(wssServer);
      wssServer.listen(options.wssPort, host);
    }
  }

  let metricsServer: HttpServer | undefined;
  if (metricsPort !== undefined) {
    // Deliberately a separate, minimal HTTP server rather than a route
    // bolted onto `wsServer` above - a Prometheus scraper's own port must
    // never collide with real MQTT-over-WS client traffic, and this way
    // metrics stay available even when `wsPort` itself is omitted.
    metricsServer = createHttpServer((req, res) => {
      if (req.method === "GET" && req.url === "/metrics") {
        const body = metrics.renderPrometheus();
        res.writeHead(200, {
          "content-type": "text/plain; version=0.0.4; charset=utf-8",
          "content-length": Buffer.byteLength(body),
        });
        res.end(body);
        return;
      }
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("not found\n");
    });
    guardServer(metricsServer, metricsHost, false);
    metricsServer.listen(metricsPort, metricsHost);
  }

  return { broker, server, wsServer, metricsServer, tlsServer, wssServer, metrics };
}

/**
 * Orderly stop: Aedes closes its clients first (a server.close() on its own
 * waits for those connections to end, which never happens while clients stay
 * connected), then every listener closes. A safety timer ends the wait if
 * something still holds on.
 */
export async function closeBroker(
  built: { broker: Aedes; server: Server; wsServer?: HttpServer; metricsServer?: HttpServer; tlsServer?: TlsServer; wssServer?: HttpServer },
  timeoutMs = 5000,
): Promise<void> {
  const closeListener = (listener: { close(callback: () => void): unknown } | undefined) =>
    new Promise<void>((resolve) => {
      if (!listener) return resolve();
      try {
        listener.close(() => resolve());
      } catch {
        resolve(); // already closed
      }
    });
  const closing = (async () => {
    await new Promise<void>((resolve) => built.broker.close(() => resolve()));
    await Promise.all([
      closeListener(built.server),
      closeListener(built.wsServer),
      closeListener(built.metricsServer),
      closeListener(built.tlsServer),
      closeListener(built.wssServer),
    ]);
  })();
  await Promise.race([closing, new Promise<void>((resolve) => setTimeout(resolve, timeoutMs).unref())]);
}

// Real, opt-in production config for the authentication/ACL/payload-limit options above -
// unset (the default) means fully open/unlimited, exactly as before these
// env vars existed. A malformed MQTT_ACL_JSON fails startup loudly rather
// than silently running unprotected.
export function loadBrokerOptionsFromEnv(): BuildBrokerOptions {
  const options: BuildBrokerOptions = {};

  if (process.env.MQTT_ACL_JSON) {
    try {
      options.acl = parseAclConfig(process.env.MQTT_ACL_JSON);
    } catch (err) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] ${(err as Error).message}`);
      process.exit(1);
    }
  }

  if (process.env.MQTT_AUTH_JSON) {
    try {
      options.credentials = parseCredentialsConfig(process.env.MQTT_AUTH_JSON);
    } catch (err) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] ${(err as Error).message}`);
      process.exit(1);
    }
  }

  if (process.env.MAX_PAYLOAD_BYTES) {
    const maxPayloadBytes = Number(process.env.MAX_PAYLOAD_BYTES);
    if (!Number.isFinite(maxPayloadBytes) || maxPayloadBytes <= 0) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] MAX_PAYLOAD_BYTES must be a positive number, got: ${process.env.MAX_PAYLOAD_BYTES}`);
      process.exit(1);
    }
    options.maxPayloadBytes = maxPayloadBytes;
  }

  for (const [name, key] of [
    ["MQTT_MAX_PACKET_BYTES", "maxPacketBytes"],
    ["MQTT_LOGIN_MAX_FAILURES", "loginMaxFailures"],
  ] as const) {
    const raw = process.env[name];
    if (!raw) continue;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] ${name} must be a whole number, 0 or more, got: ${raw}`);
      process.exit(1);
    }
    options[key] = value;
  }
  if (process.env.MQTT_RETAINED_STATE_FILE) options.retainedStateFile = process.env.MQTT_RETAINED_STATE_FILE;

  if (process.env.MQTT_WS_PORT) {
    const wsPort = Number(process.env.MQTT_WS_PORT);
    if (!Number.isInteger(wsPort) || wsPort < 0 || wsPort > 65535) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] MQTT_WS_PORT must be an integer from 0 to 65535, got: ${process.env.MQTT_WS_PORT}`);
      process.exit(1);
    }
    options.wsPort = wsPort;
  }

  if (process.env.MQTT_METRICS_PORT) {
    const metricsPort = Number(process.env.MQTT_METRICS_PORT);
    if (!Number.isInteger(metricsPort) || metricsPort < 0 || metricsPort > 65535) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] MQTT_METRICS_PORT must be an integer from 0 to 65535, got: ${process.env.MQTT_METRICS_PORT}`);
      process.exit(1);
    }
    options.metricsPort = metricsPort;
  }

  if (process.env.MQTT_TLS_CERT || process.env.MQTT_TLS_KEY) {
    if (!process.env.MQTT_TLS_CERT || !process.env.MQTT_TLS_KEY) {
      console.error("[HYDRA-UMC-MQTT-BROKER] MQTT_TLS_CERT and MQTT_TLS_KEY must be set together");
      process.exit(1);
    }
    try {
      options.tls = {
        cert: readFileSync(process.env.MQTT_TLS_CERT),
        key: readFileSync(process.env.MQTT_TLS_KEY),
        ...(process.env.MQTT_TLS_CA ? { ca: readFileSync(process.env.MQTT_TLS_CA) } : {}),
        requireClientCert: process.env.MQTT_TLS_REQUIRE_CLIENT_CERT === "1",
        certIdentity: process.env.MQTT_TLS_CERT_IDENTITY === "1",
      };
    } catch (err) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] cannot read the TLS files: ${(err as Error).message}`);
      process.exit(1);
    }
    if (options.tls.requireClientCert && !options.tls.ca) {
      console.error("[HYDRA-UMC-MQTT-BROKER] MQTT_TLS_REQUIRE_CLIENT_CERT=1 needs MQTT_TLS_CA");
      process.exit(1);
    }
    if (options.tls.certIdentity && !options.tls.requireClientCert) {
      console.error("[HYDRA-UMC-MQTT-BROKER] MQTT_TLS_CERT_IDENTITY=1 needs MQTT_TLS_REQUIRE_CLIENT_CERT=1 and MQTT_TLS_CA");
      process.exit(1);
    }
    for (const [name, key] of [["MQTT_TLS_PORT", "tlsPort"], ["MQTT_WSS_PORT", "wssPort"]] as const) {
      const raw = process.env[name];
      if (!raw) continue;
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 0 || value > 65535) {
        console.error(`[HYDRA-UMC-MQTT-BROKER] ${name} must be an integer from 0 to 65535, got: ${raw}`);
        process.exit(1);
      }
      options[key] = value;
    }
  }

  if (process.env.MQTT_WS_ALLOWED_ORIGINS) {
    options.wsAllowedOrigins = process.env.MQTT_WS_ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
  }

  for (const [name, key] of [
    ["MQTT_CONNECT_TIMEOUT_MS", "connectTimeoutMs"],
    ["MQTT_KEEPALIVE_LIMIT_SECONDS", "keepaliveLimitSeconds"],
    ["MQTT_QUEUE_LIMIT", "queueLimit"],
  ] as const) {
    const raw = process.env[name];
    if (!raw) continue;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value <= 0) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] ${name} must be a positive integer, got: ${raw}`);
      process.exit(1);
    }
    options[key] = value;
  }

  // Opt-in (off unless the variable says yes): the bridges' job commands must be signed, current and not retained. The key is not here; the bridges check the signature.
  const requireEnvelope = (process.env.MQTT_REQUIRE_COMMAND_ENVELOPE ?? "").trim().toLowerCase();
  if (requireEnvelope !== "" && !["0", "false", "no", "off", "1", "true", "yes", "on"].includes(requireEnvelope)) {
    console.error(`[HYDRA-UMC-MQTT-BROKER] MQTT_REQUIRE_COMMAND_ENVELOPE must be yes or no, got: ${process.env.MQTT_REQUIRE_COMMAND_ENVELOPE}`);
    process.exit(1);
  }
  if (["1", "true", "yes", "on"].includes(requireEnvelope)) {
    const envelope: CommandEnvelopeOptions = {};
    for (const [name, key] of [
      ["MQTT_COMMAND_MAX_SKEW_MS", "maxClockSkewMs"],
      ["MQTT_COMMAND_MAX_EXPIRES_MS", "maxExpiresInMs"],
    ] as const) {
      const raw = process.env[name];
      if (!raw) continue;
      const value = Number(raw);
      if (!Number.isSafeInteger(value) || value < 0 || (key === "maxExpiresInMs" && value === 0)) {
        console.error(`[HYDRA-UMC-MQTT-BROKER] ${name} must be a whole number of milliseconds, got: ${raw}`);
        process.exit(1);
      }
      envelope[key] = value;
    }
    options.commandEnvelope = envelope;
  }
  const envelopeAll = (process.env.MQTT_COMMAND_ENVELOPE_ALL ?? "").trim().toLowerCase();
  if (envelopeAll !== "" && !["0", "false", "no", "off", "1", "true", "yes", "on"].includes(envelopeAll)) {
    console.error(`[HYDRA-UMC-MQTT-BROKER] MQTT_COMMAND_ENVELOPE_ALL must be yes or no, got: ${process.env.MQTT_COMMAND_ENVELOPE_ALL}`);
    process.exit(1);
  }
  if (["1", "true", "yes", "on"].includes(envelopeAll)) {
    if (!options.commandEnvelope) {
      console.error("[HYDRA-UMC-MQTT-BROKER] MQTT_COMMAND_ENVELOPE_ALL needs MQTT_REQUIRE_COMMAND_ENVELOPE=yes");
      process.exit(1);
    }
    options.commandEnvelope.allCommands = true;
  }
  if ((process.env.MQTT_ALLOW_RETAINED_COMMANDS ?? "").trim() === "1") options.allowRetainedCommands = true;

  try {
    const discovery = parseDiscoveryEnv(process.env);
    if (discovery.homeAssistant) options.homeAssistant = { discoveryPrefix: discovery.discoveryPrefix };
    if (discovery.mdns) options.mdns = { name: discovery.mdnsName };
  } catch (error) {
    if (!(error instanceof DiscoveryConfigError)) throw error;
    console.error(`[HYDRA-UMC-MQTT-BROKER] ${error.message}`);
    process.exit(1);
  }

  if (process.env.MQTT_BIND_HOST) options.host = process.env.MQTT_BIND_HOST.trim();
  if (process.env.MQTT_METRICS_HOST) options.metricsHost = process.env.MQTT_METRICS_HOST.trim();

  if (process.env.MQTT_RETAINED_TTL_MS) {
    const retainedTtlMs = Number(process.env.MQTT_RETAINED_TTL_MS);
    if (!Number.isSafeInteger(retainedTtlMs) || retainedTtlMs <= 0) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] MQTT_RETAINED_TTL_MS must be a positive integer, got: ${process.env.MQTT_RETAINED_TTL_MS}`);
      process.exit(1);
    }
    options.retainedTtlMs = retainedTtlMs;
  } else if (isProduction(process.env)) {
    // A retained command must not be replayed to every future subscriber for ever. State, availability and settings are published once and stay,
    // unless the installation says which topics to keep (MQTT_RETAINED_TTL_KEEP), which expires all the others as before.
    options.retainedTtlMs = DEFAULT_PRODUCTION_RETAINED_TTL_MS;
    if (process.env.MQTT_RETAINED_TTL_KEEP === undefined) options.retainedTtlCommandsOnly = true;
  }
  if (process.env.MQTT_RETAINED_TTL_KEEP !== undefined) {
    options.retainedTtlKeep = process.env.MQTT_RETAINED_TTL_KEEP.split(",")
      .map((prefix) => prefix.trim())
      .filter((prefix) => prefix !== "");
  }

  if (process.env.MQTT_RETAINED_MAX_TOPICS) {
    const retainedMaxTopics = Number(process.env.MQTT_RETAINED_MAX_TOPICS);
    if (!Number.isSafeInteger(retainedMaxTopics) || retainedMaxTopics <= 0) {
      console.error(`[HYDRA-UMC-MQTT-BROKER] MQTT_RETAINED_MAX_TOPICS must be a positive integer, got: ${process.env.MQTT_RETAINED_MAX_TOPICS}`);
      process.exit(1);
    }
    options.retainedMaxTopics = retainedMaxTopics;
  }

  const problems = productionProblems({ ...options, certIdentity: options.tls?.certIdentity }, process.env);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`[HYDRA-UMC-MQTT-BROKER] refusing to start in production: ${problem}`);
    console.error("[HYDRA-UMC-MQTT-BROKER] set MQTT_AUTH_JSON and MQTT_ACL_JSON (see docs), or MQTT_ALLOW_ANONYMOUS=1 for an open lab broker.");
    process.exit(1);
  }
  const transportIssues = transportProblems(options, process.env);
  if (transportIssues.length > 0) {
    for (const problem of transportIssues) console.error(`[HYDRA-UMC-MQTT-BROKER] refusing to start in production: ${problem}`);
    process.exit(1);
  }
  for (const warning of transportWarnings(options, process.env)) console.warn(`[HYDRA-UMC-MQTT-BROKER] WARNING: ${warning}`);
  for (const warning of openStartWarnings({ ...options, certIdentity: options.tls?.certIdentity })) console.warn(`[HYDRA-UMC-MQTT-BROKER] WARNING: ${warning}`);

  return options;
}

async function main() {
  const options = loadBrokerOptionsFromEnv();
  const built = await buildBroker(DEFAULT_PORT, options);
  const { server, wsServer, metricsServer, tlsServer, wssServer } = built;

  server.on("error", (err) => {
    console.error("[HYDRA-UMC-MQTT-BROKER] fatal transport error:", err);
    process.exit(1);
  });

  server.on("listening", () => {
    console.log("=================================================");
    console.log(` HYDRA-UMC-MQTT-BROKER v${readPackageVersion()}`);
    console.log(" ROLE: Lightweight telemetry bridge for IoT / external integrations");
    console.log(` STATUS: Running on port ${DEFAULT_PORT} (MQTT/TCP)`);
    if (wsServer) {
      const wsPort = options.wsPort === true ? DEFAULT_WS_PORT : options.wsPort;
      console.log(` STATUS: Running on port ${wsPort} (MQTT/WebSocket)`);
    }
    if (metricsServer) {
      const metricsPort = options.metricsPort === true ? DEFAULT_METRICS_PORT : options.metricsPort;
      console.log(` STATUS: Running on port ${metricsPort} (Prometheus metrics, GET /metrics)`);
    }
    console.log("=================================================");
  });

  if (wsServer) {
    wsServer.on("error", (err) => {
      console.error("[HYDRA-UMC-MQTT-BROKER] fatal WebSocket transport error:", err);
      process.exit(1);
    });
  }

  if (metricsServer) {
    metricsServer.on("error", (err) => {
      console.error("[HYDRA-UMC-MQTT-BROKER] fatal metrics transport error:", err);
      process.exit(1);
    });
  }

  // Opt-in (MQTT_MDNS=1): announce the broker on the local network once the listeners are up. A network without multicast leaves the broker running.
  let stopMdns: (() => Promise<void>) | undefined;
  if (options.mdns) {
    const mdnsOptions = options.mdns;
    server.once("listening", () => {
      loadBonjourPublisher().then(
        (publisher) => {
          const stop = startMdns(
            publisher,
            mdnsServices(mdnsOptions.name, {
              port: DEFAULT_PORT,
              tlsPort: options.tls ? (options.tlsPort ?? DEFAULT_TLS_PORT) : undefined,
              wsPort: wsServer ? (options.wsPort === true ? DEFAULT_WS_PORT : options.wsPort) : undefined,
              version: readPackageVersion(),
              auth: (options.credentials?.length ?? 0) > 0,
            }),
            (message) => console.log(message),
          );
          stopMdns = async () => {
            await stop();
            publisher.destroy();
          };
        },
        (error: Error) => console.error(`[HYDRA-UMC-MQTT-BROKER] mDNS is on but could not start (is bonjour-service installed?): ${error.message}`),
      );
    });
  }

  // Aedes keeps its own client/subscription state in memory; on shutdown we
  // close both listeners first (stop accepting new clients on either
  // transport) then let Aedes tear down existing ones, mirroring the
  // graceful-shutdown shape used by HYDRA-UMC-SERVER's own src/server.ts.
  function shutdown() {
    console.log("[HYDRA-UMC-MQTT-BROKER] shutting down...");
    void (stopMdns ? stopMdns() : Promise.resolve()).then(() => closeBroker(built)).then(() => process.exit(0));
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// Only auto-start when run directly, not when imported by
// tests/server.test.ts.
const entryFile = process.argv[1] ? process.argv[1].split(/[/\\]/).pop() : "";
if (entryFile === "server.ts" || entryFile === "server.cjs" || entryFile === "server.js") {
  main().catch((err) => {
    console.error("[HYDRA-UMC-MQTT-BROKER] fatal startup error:", err);
    process.exit(1);
  });
}
