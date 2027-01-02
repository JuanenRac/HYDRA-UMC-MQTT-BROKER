// =============================================================================
// HYDRA-UMC MQTT BROKER - Retained safety topics kept across a restart: src/retainedStore.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
// =============================================================================

import { readFileSync, renameSync, writeFileSync } from "node:fs";

const MAX_TOPICS = 1000;

/** The retained messages of the topics that never expire, written to one JSON file at every change (the file is replaced as a whole). */
export class RetainedStore {
  private readonly messages = new Map<string, { payload: string; qos: 0 | 1 | 2 }>();

  constructor(private readonly path: string, private readonly log: (message: string) => void = console.error) {
    try {
      const data = JSON.parse(readFileSync(path, "utf8")) as Record<string, { payload?: unknown; qos?: unknown }>;
      for (const [topic, entry] of Object.entries(data)) {
        if (typeof entry?.payload === "string" && (entry.qos === 0 || entry.qos === 1 || entry.qos === 2)) this.messages.set(topic, { payload: entry.payload, qos: entry.qos });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log(`the retained state file cannot be read and starts empty: ${(error as Error).message}`);
    }
  }

  entries(): Array<{ topic: string; payload: Buffer; qos: 0 | 1 | 2 }> {
    return [...this.messages].map(([topic, entry]) => ({ topic, payload: Buffer.from(entry.payload, "base64"), qos: entry.qos }));
  }

  /** An empty payload clears the topic, as it does in MQTT. A failure to write is logged and never stops the broker. */
  set(topic: string, payload: Buffer, qos: 0 | 1 | 2): void {
    if (payload.length === 0) {
      if (!this.messages.delete(topic)) return;
    } else {
      if (!this.messages.has(topic) && this.messages.size >= MAX_TOPICS) return;
      this.messages.set(topic, { payload: payload.toString("base64"), qos });
    }
    try {
      writeFileSync(`${this.path}.tmp`, JSON.stringify(Object.fromEntries(this.messages)), { mode: 0o600 });
      renameSync(`${this.path}.tmp`, this.path);
    } catch (error) {
      this.log(`the retained state file could not be written: ${(error as Error).message}`);
    }
  }
}
