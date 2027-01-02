# Changelog

All notable changes to this project are documented here.

## [Unreleased]

## [0.2.7] - Safety topics survive restarts

- READMEs: the number of test files is the current one (30).

### Fixed

- The access list example of `.env.example` did not let the bridges subscribe to `hydra/swarm/safety/estop`, so with it no bridge heard the global stop. Each of the eight bridges may now subscribe to that topic, and none may publish there. If your own `MQTT_ACL_JSON` was copied from it, add the filter to the `subscribe` of every bridge.

### Changed

- `ws`, the library of the MQTT-over-WebSocket listener, is now 8.23.4 or newer.
- A retained message on a command topic (`.../cmd/<verb>`) is refused; `MQTT_ALLOW_RETAINED_COMMANDS=1` accepts it.
- A production start with no `MQTT_RETAINED_TTL_MS` of its own expires only the retained commands, so the state, the availability and the settings of a bridge no longer disappear after 24 hours.
- The container runs as the `node` user, installs with `npm ci` and uses Node 22, as the workflows do; the build and start scripts use `npm ci`.

### Added

- A connection that announces a packet over the limit (`MQTT_MAX_PACKET_BYTES`, 1 MiB by default, 0 off) is closed before the packet is buffered or the client has logged in.
- After repeated failed logins of one address and user name the next ones are paused (`MQTT_LOGIN_MAX_FAILURES`, 10 by default, 0 off); the metrics count `hydra_mqtt_auth_failures_total`.
- `MQTT_RETAINED_STATE_FILE` keeps the retained safety topics across a restart. Off by default.
- `MQTT_COMMAND_ENVELOPE_ALL=yes` asks the signed envelope of every command that is not a stop or a read.
- The example ACL lets the server send every stop the bridges answer and gives the droid bridge its rule; the topic guide lists `cmd/reset_rearm` and the droid verbs.
- A screenshot in the README, in the eight languages, from a real run with made-up sample data.
- READMEs: the safety note says which real machines motion commands have moved (a 3D printer and a pick and place machine, not a CNC or a laser).
- README (eight languages): the deployment row says the broker is used for real by its maintainer.

### Fixed

- The old `scripts/bump-version.mjs` now calls `bump_manifest_version.py`, so there is one versioning rule.
- With the command envelope on, an expired `cmd/job` of phase ABORT is passed on to the bridge instead of being refused, and the broker logs it (`AUDIT`); the bridge checks its signature.
- With a payload limit, an envelope or a retained limit and no ACL, a client could publish under `$SYS/` and disconnect another client.
- Topics chosen by a client are cleaned before they are written to the log.
- **A retained global stop is no longer erased after 24 hours:** the safety topics (`hydra/swarm/safety/`) do not expire. `MQTT_RETAINED_TTL_KEEP` changes the list.

## [0.2.6] - Strict listen port and boundary tests

### Fixed

- The listen port (`HYDRA_UMC_BROKER_PORT` and the shared `PORT`) must now be plain ASCII decimal digits in the range 1 to 65535. Forms that `Number()` used to take as a port (hexadecimal `0x50`, octal `0o120`, exponent `1e2`, a sign, surrounding spaces or a trailing line break) are refused and the default port is used instead; the boundary tests cover them.

### Changed

- The README files in the eight languages state the current number of automated tests, 326.

### Added

- Deterministic boundary and failure tests for the port parsing, the command-envelope time window, its shape checks and the validation of its options (`tests/limits-edges.test.ts`).

### Changed

- The lock of the shared tools records the current text of `tools/status_lights.py` and `tools/universal_readme_check.py`.
- The name and e-mail of the author are now in the file headers.

## [0.2.5] - Current shared tools and README, no scheduled workflows

- **The shared project tool is refreshed:** `doctor` counts a CHANGELOG note written right under the version heading, and the ecosystem release check reports a clear problem when `repositories` is not a list.
- **The README is regenerated from its source:** the iOS app is listed as SwiftUI in the related repositories, in the eight languages.

- **The shared tool lock no longer names the removed workflow:** `tools/shared_tools.lock.json` drops `dashboard-dispatch.yml`, which is not part of the repository any more.

- **No workflow runs on a timer any more:** the scheduled triggers (and the notice sent to the central dashboard, where there was one) are removed, so GitHub Actions only works on the software of this repository when it changes or when a person starts it.

## [0.2.4] - Hardening and fixes

- **A web page can no longer use this service through the browser of its own machine:** with no token configured, a page opened on the same computer could point its domain at 127.0.0.1 (DNS rebinding) and reach the HTTP API. While the service listens on loopback with no token, a request whose `Host` or `Origin` header does not name this machine now gets `421`; `HYDRA_UMC_MQTT_BROKER_ALLOWED_HOSTS` lists other names to accept (comma separated). A service with a token is not affected.

- **More tests for the password command, the byte counters and the mDNS adapter, and a floor for the coverage:** the command that hashes a password is run with the output and the exit replaced (it refuses fewer than twelve characters with one line and never prints the password, and what it prints is accepted by the broker), the byte counters are checked for an error followed by a close, an error alone and several sockets, and the adapter of the mDNS package is checked against a recorder. The coverage job now fails under 85 % of lines, below the 86.7 % measured on main.

## [0.2.3] - The README gives the right number of test files

- **The README gives the right number of test files** and says that the sign-in of a connection is optional outside production.

- **Overlapping client ID prefixes are refused in production:** two credentials where the `clientIdPrefix` of one is the start of the longer prefix of the other would let the first connect with the client ID of the second, dropping its session; a production start now refuses that (`MQTT_ALLOW_OVERLAPPING_PREFIXES=1` accepts it, a development start warns). Credentials with the very same prefix still share one identity. Unit tests.
- **A cap on the topics that hold a retained message, and two metrics for them:** `MQTT_RETAINED_MAX_TOPICS` (the `retainedMaxTopics` option, off by default) refuses a retained message on one more topic once the cap is reached, so a client with a wide publish right cannot grow the memory of the broker without end; a new value for a topic that already holds one and a clearing message are always accepted. The metrics list `hydra_mqtt_retained_topics` (topics that hold one now) and `hydra_mqtt_retained_expired_total` (cleared because they outlived their time to live). A broker test and a test of the options read from the environment cover it.

- **A client id or a topic is written to the log without control characters:** a line break, an escape or another control character in a client id or a topic becomes a `?` and an id longer than 128 characters is cut, so a client that names itself with a line break cannot forge a line of the log; a plain id is written as it was. Unit tests cover it.

- **Simulation of failure and recovery:** the simulation bench now also runs a client that goes silent after its first packet (declared dead after one and a half keep-alive periods, its will delivered, the connection closed), two clients with one identity (the newer takes over, the older is dropped), a robot that is away while its commands wait (kept in order for a persistent session, dropped for a clean one) and a broker that is restarted under a live fleet (clients reconnect, resubscribe and the traffic resumes). The evidence level is `simulator`; a run on the real bench with a real fleet stays pending.


## [0.2.2]

- **The SDK pin and the shared tools are up to date:** the SDK dependency names the newest release tag, and the shared tools are the canonical copies again.
- **The fixed ports of the tests are below the range the system hands out to outgoing connections:** a port in that range could already be the local end of a client socket of another test file running at the same time, which failed the metrics tests with "address already in use" now and then.
- **Tests of the start options and of the version:** the options read from the environment (`loadBrokerOptionsFromEnv`, now exported for the tests) are tested at the edges of every number, for the TLS files, the allowed origins, the command envelope, the retained time to live, the addresses, the rules and a production start without protection; the version read from package.json is tested with a missing, damaged or empty file. No behaviour changes.
- **README: the platform statement:** a note says that where the README speaks of the CM5 it means the pilot bench that runs today, and that the target platform of HYDRA-UMC, an NVIDIA Jetson Orin NX 16 GB, is a design that has not been built or tested.
- **An ACL element for the server:** `.env.example` and the bridge topics guide give the rule of the gateway of the server (it reads the state and the health of every bridge and publishes the default verbs, the signed settings and its own status, nothing else), and a test checks it against the topics the gateway uses.

- Build version synchronized with `hydra-umc.project.json` and the repository-native version source.

## [0.2.1] - Dependencies updated: the npm dependencies move to their latest compatible releases (aedes 1.2, bonjour-service 1.4, ws 8.22, mqtt 5.16, tsx 4.23 and the Node type definitions); TypeScript stays on its current line. (and 1 more changes)

- **Dependencies updated:** the npm dependencies move to their latest compatible releases (aedes 1.2, bonjour-service 1.4, ws 8.22, mqtt 5.16, tsx 4.23 and the Node type definitions); TypeScript stays on its current line.

- **The build test of the repository compiles only on CI or when allowed:** for the stacks that compile (`rust`, `go`, `android`, `flutter`, `firmware-c`), `tools/build_test.py` prints `BUILD_TEST=SKIPPED` with exit status 2 on a plain PC, never a pass; `ALLOW_LOCAL_BUILD=1` allows it and a CI runner always may. The `python` and `node` stacks are not locked.

## [0.2.0] - Announcement of the broker on the local network, Home Assistant discovery for the bridges and a documented access list for the swarm topics

- **The broker can announce itself with mDNS, off by default:** `MQTT_MDNS=1` announces `_mqtt._tcp` (and `_secure-mqtt._tcp` with TLS and `_mqtt-ws._tcp` with the WebSocket listener) once the listeners are up, with only the product, the version and whether TLS and sign-in are on in the text; `MQTT_MDNS_NAME` changes the name. A network without multicast leaves the broker running and the log says which service could not be announced, and the announcement is withdrawn on stop. Any switch other than `1` or `0` stops the start.

- **Home Assistant finds the machine bridges, off by default:** `MQTT_HOME_ASSISTANT=1` makes the broker publish, once and retained, the configs of a connectivity sensor and a state sensor the first time a bridge publishes its health on `hydra/bridges/<name>/health` (at most 64 bridges; `MQTT_HOME_ASSISTANT_PREFIX` changes the discovery prefix). It is checked with a real broker and real clients.

- **The `hydra/swarm/...` topics of the server are proven under an ACL and documented:** the MQTT bridge of HYDRA-UMC-SERVER publishes the state of the robots there and carries out commands; `docs/SWARM_AND_DISCOVERY.md` gives the ACL (the server publishes state, an operator account commands, a dashboard only reads) and a test runs it against a real broker. The README no longer says that the state of the robots is not on the broker.

- **An opt-in filter on the job command topics:** `MQTT_REQUIRE_COMMAND_ENVELOPE=yes` (or the `commandEnvelope` option, with `MQTT_COMMAND_MAX_SKEW_MS` and `MQTT_COMMAND_MAX_EXPIRES_MS` for its limits) refuses a PUBLISH to `hydra/bridges/<name>/cmd/job` that is retained, not JSON, unsigned (no `issued_at_ms`, `expires_in_ms` or 64-digit `signature`), expired, issued in the future by more than the skew or too long-lived, so it never reaches a bridge. The broker does not check the signature (the bridge does); off by default, and a misspelt switch or limit stops the start. The topic catalog describes it and the retained `health` topic of the bridges.

- **Development tools brought to their current major versions:** Vitest 5, TypeScript 7 and Node.js 22 for the tests and the CI. The typecheck, the 163 tests and the bundle pass.

## [0.1.9] - Dependencies with known vulnerabilities updated

- **Dependencies with known vulnerabilities are updated:** the address library moves to its patched release inside the same major version; only the lock file changes.
## [0.1.8] - A variable of its own for the listen port, the availability topics in the bridge topic catalog and the universal README

- **The listen port has a variable of its own:** `HYDRA_UMC_BROKER_PORT` wins over the shared `PORT`, which several services of one machine read (a shared environment file could put the broker on the port of the server without any error). `PORT` still works as a last resort and prints a warning.

- **README in the universal layout:** the README and its seven translations follow the layout that the four families share (22 sections in a fixed order), with an architecture picture and a repository-structure picture drawn from `docs/architecture.json` and `docs/structure.json`; the CI validator checks both pictures and the file tree.

- **The layout of the README is checked in the CI:** the validator runs `tools/universal_readme_check.py` and lists, as a warning, what differs from the universal layout of the README.
- The bridge topic catalog (`docs/BRIDGE_TOPICS.md`) describes the `availability` topics, the events, the MTConnect and SMEMA topics, the OpenPnP identity fields, the printer's emergency stop, who publishes the commands, and which bridges (AMR, UAV, DROIDS) it does not cover.

## [0.1.7] - TLS is required away from loopback

- **TLS is required away from loopback.** A production start refuses to run when the plain MQTT listener is open beyond this machine (the default is every interface) and TLS is not configured; `MQTT_BIND_HOST=127.0.0.1`, TLS, or `MQTT_ALLOW_PLAINTEXT=1` (a trusted network, on purpose) lets it start. Every start warns about a plain listener that is not on loopback, and about one that stays open next to TLS.
- A password in `MQTT_AUTH_JSON` may be stored as a scrypt hash (`scrypt$N$r$p$salt$hash`, written by `npm run hash-password`); plain passwords keep working, a malformed hash stops the start, and the hash is derived off the event loop. A production start does not judge the length of a hash.
- `MQTT_TLS_CERT_IDENTITY=1` (with mutual TLS) identifies a client by the CN of its verified certificate, which must prefix its client ID, and applies the ACL of that name with no password; it works over TLS and secure WebSocket, and a production start then does not demand `MQTT_AUTH_JSON`. Off by default.
- `MQTT_CONNECT_TIMEOUT_MS`, `MQTT_KEEPALIVE_LIMIT_SECONDS` and `MQTT_QUEUE_LIMIT` set the matching limits of the broker; unset keeps the defaults.
- The README counters say 159 tests in 12 files.
- Building no longer changes the version; raising it is the explicit `bump` command (`python tools/hydra_project_tool.py bump`). The build scripts only report the version they built, and CI fails if a build script runs a bump.
- The banner follows the animated style of the ecosystem banners, with the name, the kind and the technologies of the project.
- Added `tools/hydra_project_tool.py`: the same `validate`, `test`, `version`, `status` and `bump` commands in every repository. The checks run with `HYDRA_UMC_CI=1` and fail if the version changes; only `bump` changes it.

## [0.1.6]

- Maturity is functional: nothing here has been verified on real hardware yet.
- The READMEs say, in the eight languages, what is planned and what has only been tested against fakes, emulators or fixtures, and carry a short safety and security status note.

## [0.1.5]

- Build version synchronized with `hydra-umc.project.json` and the repository-native version source.
- The licence is written as GPL-3.0-or-later in every header and in the package metadata.

## [0.1.4] - TLS, orderly shutdown, WebSocket cleanup and retained expiry without a live delivery

- Retained messages that reach `MQTT_RETAINED_TTL_MS` are now removed straight from the store. Before, the expiry published an empty message that live subscribers received as a fresh (empty) command.
- Optional TLS: `MQTT_TLS_CERT` / `MQTT_TLS_KEY` open an MQTT-over-TLS listener (`MQTT_TLS_PORT`, default 8883) and `MQTT_WSS_PORT` a secure WebSocket one; `MQTT_TLS_CA` with `MQTT_TLS_REQUIRE_CLIENT_CERT=1` requires a client certificate.
- A WebSocket connection is closed when the broker rejects its client (protocol error, failed login, ACL, keep-alive), a last DISCONNECT is no longer lost on close, frames above the payload cap are refused and `MQTT_WS_ALLOWED_ORIGINS` limits browser origins.
- Shutdown closes the connected clients first, so SIGTERM stops the broker in a moment instead of waiting for the kill timeout.
- Client IDs of up to 128 characters are accepted at MQTT 3.1 (the bridges' `hydra-umc-bridge-printer3d` is 26).
- A topic filter such as `a/#/b` or `a+` in `MQTT_ACL_JSON` now stops the start instead of being read differently by the publish and subscribe checks.
- New metric `hydra_mqtt_acl_denied_total`; a socket that errors without closing no longer stays counted.
- The READMEs in the 8 languages list TLS and the test count (96 tests in 10 files); `.env.example`, `SECURITY.md` and `docs/BRIDGE_TOPICS.md` describe the new options and limits.

## [0.1.3] - Production policy, verified identity for the ACL, retained TTL and bind host

- A production start (`NODE_ENV=production`, which the Dockerfile sets) now refuses to run without `MQTT_AUTH_JSON` and `MQTT_ACL_JSON`, with passwords of fewer than 16 characters or example values, with an ACL rule that covers the prefix of every credential, or with a rule that matches every client; `MQTT_ALLOW_ANONYMOUS=1` states on purpose that it is an open lab broker. An open start prints what it leaves unprotected.
- The ACL is evaluated against the identity the credential proved (its own `clientIdPrefix`), not against the client ID the client chose: a `bridge-` credential that connects as `bridge-cnc-1` gets the rights of the rule that covers `bridge-`, never those of a more specific `bridge-cnc-` rule that comes first.
- A production broker expires retained messages after 24 hours unless `MQTT_RETAINED_TTL_MS` says otherwise, so a stale retained command is not replayed for ever.
- New `MQTT_BIND_HOST` and `MQTT_METRICS_HOST` choose the interface the listeners bind to (default: every interface, as before).
- `tests/security.test.ts` covers the production policy, the verified principal and, over a real TCP connection, the case of the credential that connects with a more specific client ID.
- Documented in the `.env.example` and in the 7 READMEs, plus a Portuguese README.

## [0.1.2]

- **Prometheus-format metrics exporter (`metricsPort`, `MQTT_METRICS_PORT`).**
  Real, always-maintained counters for this broker's own operational
  health - connected clients (TCP + WebSocket), total messages received
  from real clients, and total bytes read/written across every client
  connection (straight from Node's own per-socket counters, so it holds
  for the plain-TCP and WebSocket listeners alike). Exposed on a
  dedicated `GET /metrics` HTTP listener in the standard Prometheus
  exposition text format, so any off-the-shelf Prometheus/Grafana setup
  can scrape this broker with zero custom parsing. A separate port from
  both MQTT listeners so scraping never shares a port with real MQTT
  traffic. Omitted (the default) starts no metrics listener at all,
  unchanged from before this option existed.

## [0.1.1]

- **Opt-in real expiry for retained messages (`retainedTtlMs`).**
  Aedes retains a `PUBLISH` with `retain: true` indefinitely by default -
  a bridge/tool that died mid-session with a stale command retained kept
  replaying that exact command to every future subscriber forever. A new
  `retainedTtlMs` option (also settable via `MQTT_RETAINED_TTL_MS`)
  tracks when each retained topic was last (re)set and actively clears
  it (a real empty-payload retained publish, the standard MQTT way) once
  it's older than the limit; a real re-publish restarts its own clock.
  Omitted (the default) means unlimited retained lifetime, unchanged
  from before this option existed. This complements a sibling bridge's own
  client-side defense (a bridge must never blindly trust a retained
  replay as a live command) with a broker-side one: retained state
  itself now has a real expiry. 5 new tests in
  `tests/retained-ttl-broker.test.ts`, real broker/client end to end.

## [0.1.0] - Honesty check section in every README

Added a "Honesty check" paragraph right after the badges in `README.md`
and all 6 translated READMEs, naming the real, tested modules
(`src/server.ts`, `src/acl.ts`, `src/auth.ts`) and the real test count
(62 passing across 6 files). States plainly that mDNS/Home Assistant
discovery is planned only with zero code behind it, and that the
`hydra/swarm/...` topic shape in the flow diagram is the intended
future shape once HYDRA-UMC-SERVER's own state is bridged onto MQTT -
only the 5 external machine bridges' `hydra/bridges/<name>/...` topics
are real and wired today. Documents the real, current state of what's
implemented vs. planned; no behavior changed.

## [0.0.9] - bind authenticated identity to a real client-ID prefix

- 
  `credentialsAuthenticate` verified username/password only - `src/acl.ts`'s
  own rules key entirely off client ID prefix, and a client ID is
  client-chosen, unrelated to which credential authenticated it. A real,
  valid but lower-privilege credential could authenticate normally, then
  simply declare a different, more-privileged client ID in CONNECT and pass
  an ACL its own identity was never granted. `BrokerCredential` now requires
  a `clientIdPrefix`; CONNECT is rejected (standard bad-username-or-password
  CONNACK) unless the declared client ID actually starts with the matched
  credential's own prefix, binding the verified principal to the identity
  space the ACL actually authorizes it for. `SECURITY.md`, `README.md` and
  `.env.example` corrected to describe this real binding instead of
  overstating what username/password verification alone already provided.
  9 new tests (unit + two real broker/client end-to-end scenarios,
  including the combined auth+ACL case the finding itself describes):
  `npx vitest run` - 62/62 passing; `npx tsc --noEmit` clean.
- **`buildBroker()` gained an opt-in `wsPort` option (`MQTT_WS_PORT` env var)**
  wiring a real second listener onto the SAME broker instance, alongside the
  existing plain-TCP one - found on code review: this README's own "Websockets Support" feature was listed as
  "planned - not implemented" with no `ws`/websocket dependency in
  `package.json` at all. Authentication/ACL/payload-limit hooks apply to a
  WS-connected client exactly as they do to a TCP one, since Aedes itself
  (not the transport) evaluates them.
- **New `wsToDuplex()`** adapts a `ws` connection into the Duplex
  `broker.handle()` already accepts - deliberately NOT `ws`'s own
  `createWebSocketStream()` helper (tried first): a real, reproducible bug
  was found against it (and against an equivalent hand-rolled Duplex, so
  it isn't specific to one implementation) - a caller that writes one MQTT
  packet as many small successive WS messages (e.g. `mqtt.js`'s own
  Node-side WS client, unlike its browser build, which batches writes)
  made Aedes's own internal read-batching stop re-triggering reads after
  the first tiny chunk, hanging the CONNECT handshake forever with no
  error on either side. Coalescing every WS message that arrives within
  the same event-loop turn into one `push()` (so a real multi-frame packet
  is joined back into a single chunk before Aedes ever sees it) sidesteps
  the hang entirely.
- New `tests/ws-broker.test.ts`: a real MQTT client (the `mqtt` npm
  package) connects over a real `ws://` socket, and a real PUBLISH from
  that WS client is confirmed delivered to a separate TCP-connected
  subscriber - proving both transports reach the same broker.

## [0.0.8] - External machine bridge topic catalog

- **`docs/BRIDGE_TOPICS.md`** (new) - the real, shared `hydra/bridges/
  <name>/...` topic convention `HYDRA-UMC-BRIDGE-CNC`/`-LASER`/`-OPENPNP`/
  `-PRINTER3D`/`-ROS2` now all use to reach this broker (each ships its
  own `mqtt_transport.py`, per the ecosystem's own "MQTT via the real
  broker, real commands included" decision) - the shared `cmd/job` gate
  every bridge answers identically, and each bridge's own per-topic real
  commands (never inventing authority beyond what each bridge's Python
  API already had).
- **`.env.example`** - a real `MQTT_ACL_JSON` example scoping all 5
  bridges to their own `hydra/bridges/<name>/#` namespace, keyed by each
  bridge's own real `run_forever()` client ID default - commented out by
  default, same opt-in convention as the existing ACL example.

## [0.0.7] - Fixed the Docker image: MODULE_NOT_FOUND on every real run

- **`Dockerfile`'s runtime stage never installed dependencies** - real bug
  found live building and running this image for the first time (as part
  of HYDRA-UMC-GATEWAY-INDUSTRIAL's own `docker-compose.yml`): the build
  stage bundles with esbuild's own `--packages=external` (deliberate -
  keeps real npm dependencies as real `require()` calls rather than
  inlining them), so the runtime stage needed them installed separately -
  it never was, so the container crashed immediately with
  `MODULE_NOT_FOUND` on every real start. Now copies `package-lock.json`
  too and runs `npm ci --omit=dev` in the runtime stage, the same pattern
  HYDRA-UMC-OS's own `install_server.sh` already uses for
  HYDRA-UMC-SERVER (also esbuild + `--packages=external`). Verified live:
  the container now starts and stays up, and
  `HYDRA-UMC-GATEWAY-INDUSTRIAL`'s own `GET /status` reports this service
  reachable with a real measured latency.

## [0.0.6] - Validate programmatic listener port and payload limits

- **`buildBroker()`** - validated its own `port` (integer, 0..65535) and
  `options.maxPayloadBytes` (positive safe integer) arguments before opening
  the broker, matching the existing environment-variable validation path -
  a caller embedding this broker programmatically got the same guarantees
  as the CLI/env-driven path already had.
- 51/51 tests passing.

## [0.0.5] - Real ecosystem live-status opt-in

- **`hydra-umc.project.json`** declares its real `service.port` (1883,
  the default MQTT/TCP listen port) - HYDRA-UMC-SERVER's ecosystem
  status endpoint now does a real TCP-connect probe against it instead
  of only reporting static manifest metadata. No `health_path` (this is
  a raw MQTT/TCP protocol, not HTTP), so the probe is a bare connect.

## [0.0.4] - fixed after a code review

- **`src/acl.ts`** - removed a dead source-comment reference. No functional
  change - the surrounding security limitation remains self-contained.

## [0.0.3] - Real, verifiable topic ACL and payload size limit

- **`src/acl.ts`** (new) - real, verifiable per-client-ID-prefix topic ACL. `topicMatchesFilter()` is a real MQTT wildcard matcher (`+`/`#`) for a concrete PUBLISH topic. `isSubscriptionWithinScope()` is the check specifically called for here: a client's own SUBSCRIBE request is itself a filter that can carry `+`/`#`, so a segment-by-segment scope check proves a requested filter (e.g. `hydra/robots/#`) can never match more than an allow-rule (e.g. `hydra/robots/+/status`) actually granted - a naive "does it overlap" check would have let a client escalate its own subscription into someone else's topics. `isPublishAllowed()`/`isSubscribeAllowed()` are real default-deny: a client with no matching rule, or a rule that doesn't list the exact topic, is denied.
- **`buildBroker(port, options)`** (`src/server.ts`) gained an optional `{ acl, maxPayloadBytes }` - both fully opt-in, unset means every pre-existing behavior (open access, unlimited payload) is unchanged. When set, `authorizePublish`/`authorizeSubscribe` hooks enforce them against Aedes for real.
- **`MQTT_ACL_JSON`/`MAX_PAYLOAD_BYTES`** (new env vars, `main()`) - real production config, not just a library option only tests exercise. `parseAclConfig()` validates the JSON shape and fails startup loudly (not silently) on malformed config.
- 22 new tests: `tests/acl.test.ts` (20, pure unit tests of the matching/scope/config-parsing logic) + `tests/acl-broker.test.ts` (9, real `mqtt` client against a real Aedes broker - a robot publishing/subscribing within its granted scope succeeds; a robot attempting a topic its rule never granted, an ID matching no rule at all, or an oversized payload all get real behavior verified, not assumed: **Aedes closes the whole connection** on a denied PUBLISH rather than NACKing just that message - found by running the test against the real broker, not by reading the docs; a denied SUBSCRIBE instead returns SUBACK reason 128, which this MQTT.js client surfaces as a real error) = 39 total, all passing.
- Real verification beyond the test suite: built the actual `dist/server.cjs`, ran it with real `MQTT_ACL_JSON`/`MAX_PAYLOAD_BYTES` env vars, and connected real `mqtt` clients over a real socket - a robot publishing its own status succeeded, the same robot ID publishing to an ungranted topic got disconnected, and an oversized payload got disconnected too.
- `.env.example` documents both new variables.

## [0.0.2] - Fixed a real bug: the broker never actually accepted clients

- **Real bug found and fixed**: Aedes 1.x moved persistence/mqemitter setup into an explicit async `broker.listen()` step (a real API change from the 0.x factory-function shape the original scaffold was written against). Without it, every real MQTT `CONNECT` reached the broker over a real TCP socket but silently hung until the client's own connack timeout fired - the broker looked "up" (the TCP port accepted connections) but no client could actually complete a session. Found via a real `mqtt` client timing out in this project's own tests, not by inspection - `mqtt_probe.mjs`/`mqtt_probe2.mjs` diagnostic scripts isolated it down to a missing `await broker.listen()` before the TCP listener starts.
- **`src/server.ts`** refactored: broker construction now lives in an exported, async `buildBroker(port)` (awaits the real `broker.listen()` fix above) so tests can start a real broker on a test port without going through `main()`.
- **`tests/server.test.ts`** - 4 real tests using the `mqtt` npm package (a real client, not a mock) against a real Aedes broker over a real TCP socket: CONNECT succeeds, a real PUBLISH is delivered to a real SUBSCRIBEd client, a client subscribed to a different topic does not receive it, and a real retained message is delivered to a client that subscribes afterward. These are exactly the tests that would have caught the `listen()` bug above had they existed sooner.
- **`src/version.ts`** - added for consistency with the rest of the family (not yet wired into a broker-reported version string, since Aedes doesn't expose one in its own protocol responses the way OPC-UA's `buildInfo` or MTConnect's XML header do).
- **`build.sh`/`build.bat`** - now run the real test suite (`npm test`, vitest) as a required step before compiling; a failing test fails the build.

## [0.0.1] - Automatic version bump on build

- Added `scripts/bump-version.mjs` (copied/adapted from HYDRA-UMC-SERVER's
  own) and wired it into `package.json`'s `build` script - this project
  no longer relies on a manual version edit before each real build, like
  every other Node project in the ecosystem.

## [0.0.0] - Initial scaffolding

- **`src/server.ts`** - minimal real entry point. No broker logic yet - a real MQTT broker bridging this cell's own event stream lands in a later pass.
- **`package.json`** - project metadata, no runtime dependencies yet.
- **`build.sh` / `build.bat`** - `npm install && npm run build`.
- **`dev.sh` / `dev.bat`** - run against source directly (no build step) for local development.

## Earlier history

### Documentation - Corrected protocol version claim

- **README (all 7 languages), `package.json`, `src/server.ts`, `CONTRIBUTING.md`** - corrected
  "MQTT v5" to the real protocol this broker speaks: MQTT 3.1.1. `aedes@1.1.1` (the
  pinned dependency) only implements MQTT 3.1/3.1.1; verified live by connecting a real
  `mqtt` client with `protocolVersion: 5`, which the broker refuses with `Connection
  refused: Unacceptable protocol version`. `CONTRIBUTING.md` also corrected "JWT-based
  authentication" to the real mechanism (`MQTT_AUTH_JSON` CONNECT username/password) and
  its reference to a non-existent `tests/load_test.js` to the real Vitest suite.
  Documentation-only - no code behavior changed, no version bump.

- **`src/auth.ts`** (new) - validates the `MQTT_AUTH_JSON` credential list,
  rejects blank or duplicate user names at startup, and verifies matching
  password buffers with Node's constant-time comparison primitive. Secrets
  are never written to logs or errors.
- **`src/server.ts`** - `buildBroker()` now accepts optional credentials and
  rejects unauthenticated MQTT CONNECT attempts with the standard bad
  username/password CONNACK outcome. Authentication remains opt-in so an
  existing local broker stays compatible until explicitly configured.
- **`.env.example`** documents secure deployment of `MQTT_AUTH_JSON` and why
  authenticated identity must be paired with the topic ACL.
