// =============================================================================
// HYDRA-UMC MQTT BROKER - tests/metrics-sockets-edges.test.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
//
// The byte counters of the metrics when connections end in the ways a network gives: an error followed by a close, a close alone, an error alone, and several sockets at once.
// A socket is a plain object here; the same counters against real sockets are in metrics-broker.test.ts.
// =============================================================================

import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { MetricsRegistry } from "../src/metrics.js";

class FakeSocket extends EventEmitter {
  constructor(
    public bytesRead: number,
    public bytesWritten: number,
  ) {
    super();
  }
}

describe("the byte counters follow the sockets", () => {
  it("count an open socket live and keep its bytes after it closes", () => {
    const registry = new MetricsRegistry();
    const socket = new FakeSocket(10, 20);
    registry.trackSocket(socket);
    expect(registry.snapshot()).toMatchObject({ bytesInTotal: 10, bytesOutTotal: 20 });
    socket.bytesRead = 15;
    expect(registry.snapshot().bytesInTotal).toBe(15);
    socket.emit("close");
    expect(registry.snapshot()).toMatchObject({ bytesInTotal: 15, bytesOutTotal: 20 });
  });

  it("never count a connection twice when an error is followed by a close", () => {
    const registry = new MetricsRegistry();
    const socket = new FakeSocket(7, 9);
    registry.trackSocket(socket);
    socket.emit("error");
    socket.bytesRead = 1000; // whatever happens to the object after it ended is not traffic of this connection
    socket.emit("close");
    expect(registry.snapshot()).toMatchObject({ bytesInTotal: 7, bytesOutTotal: 9 });
  });

  it("end the tracking on an error that is not followed by a close", () => {
    const registry = new MetricsRegistry();
    const socket = new FakeSocket(3, 4);
    registry.trackSocket(socket);
    socket.emit("error");
    expect(registry.snapshot()).toMatchObject({ bytesInTotal: 3, bytesOutTotal: 4 });
  });

  it("sum several sockets, open and closed", () => {
    const registry = new MetricsRegistry();
    const sockets = [new FakeSocket(1, 2), new FakeSocket(10, 20), new FakeSocket(100, 200)];
    for (const socket of sockets) registry.trackSocket(socket);
    sockets[1].emit("close");
    expect(registry.snapshot()).toMatchObject({ bytesInTotal: 111, bytesOutTotal: 222 });
    sockets[0].emit("error");
    sockets[2].emit("close");
    expect(registry.snapshot()).toMatchObject({ bytesInTotal: 111, bytesOutTotal: 222 });
  });

  it("never let the connected clients go below zero and write every counter in the text", () => {
    const registry = new MetricsRegistry();
    registry.clientDisconnected();
    registry.clientDisconnected();
    expect(registry.snapshot().connectedClients).toBe(0);
    registry.clientConnected();
    registry.messagePublished();
    registry.aclDenied();
    registry.retainedExpired();
    registry.setRetainedTopicsSource(() => 4);
    const text = registry.renderPrometheus();
    for (const line of [
      "hydra_mqtt_connected_clients 1",
      "hydra_mqtt_messages_total 1",
      "hydra_mqtt_acl_denied_total 1",
      "hydra_mqtt_retained_topics 4",
      "hydra_mqtt_retained_expired_total 1",
    ]) {
      expect(text).toContain(`\n${line}\n`);
    }
    expect(text.endsWith("\n")).toBe(true);
  });
});
