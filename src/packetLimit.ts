// =============================================================================
// HYDRA-UMC MQTT BROKER - Packet size limit before authentication: src/packetLimit.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
// =============================================================================

import type { Duplex } from "node:stream";

/** The largest packet accepted when nothing else says so: the topics of this broker carry small JSON messages. */
export const DEFAULT_MAX_PACKET_BYTES = 1024 * 1024;
/** Room a PUBLISH needs on top of its payload: a topic of 65535 bytes, its length and the message id. */
export const PACKET_OVERHEAD_BYTES = 65_540;

/**
 * Follows the fixed headers of the MQTT packets of one connection. Returns a function that takes each received chunk and answers false as soon as a packet
 * announces more than `maxBytes` (or a length that is not MQTT), before its body has been buffered.
 */
export function packetSizeGuard(maxBytes: number): (chunk: Uint8Array) => boolean {
  let bodyLeft = 0;
  let inHeader = false; // the type byte was read, the remaining length is being read
  let length = 0;
  let multiplier = 1;
  return (chunk) => {
    let i = 0;
    while (i < chunk.length) {
      if (bodyLeft > 0) {
        const skip = Math.min(bodyLeft, chunk.length - i);
        bodyLeft -= skip;
        i += skip;
        continue;
      }
      const byte = chunk[i++]!;
      if (!inHeader) {
        inHeader = true;
        length = 0;
        multiplier = 1;
        continue;
      }
      length += (byte & 0x7f) * multiplier;
      if (length > maxBytes) return false;
      if ((byte & 0x80) !== 0) {
        multiplier *= 128;
        if (multiplier > 128 ** 3) return false;
        continue;
      }
      inHeader = false;
      bodyLeft = length;
    }
    return true;
  };
}

/** Puts the guard in front of what `stream` receives: the connection is destroyed at the first packet over the limit. */
export function limitPacketSize(stream: Duplex, maxBytes: number, refused: () => void): void {
  const accept = packetSizeGuard(maxBytes);
  const push = stream.push.bind(stream);
  stream.push = (chunk: unknown, encoding?: BufferEncoding): boolean => {
    if (chunk instanceof Uint8Array && !accept(chunk)) {
      refused();
      stream.destroy();
      return false;
    }
    return push(chunk, encoding);
  };
}
