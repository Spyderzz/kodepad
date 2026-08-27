/**
 * Spectator Delay Buffer
 *
 * Implements a FIFO buffer for each room that delays Yjs updates
 * for spectator connections. Both document state AND awareness data
 * go through the delay to prevent side-channel leaks.
 *
 * Architecture:
 * - Live Y.Doc: used by collaborators/owner (no delay)
 * - Delayed Y.Doc: used by spectators, receives updates after delayMs
 * - Buffer stores updates with timestamps
 * - Every 100ms, a tick applies updates older than now - delayMs to the delayed doc
 */
import * as Y from 'yjs';
import { logger } from '../lib/logger.js';

interface BufferedUpdate {
  update: Uint8Array;
  timestamp: number;
}

export class SpectatorDelay {
  private delayMs: number;
  private buffer: BufferedUpdate[] = [];
  private delayedDoc: Y.Doc;
  private ownsDelayedDoc: boolean;
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private lastAppliedIndex: number = 0;

  /**
   * @param delayMs  Delay applied to spectator updates, clamped to 5-60s.
   * @param delayedDoc  Optional externally-owned doc to apply delayed updates
   *   to. Callers pass the shared doc that spectator connections sync against;
   *   when omitted a private doc is created and owned by this instance.
   */
  constructor(delayMs: number = 7000, delayedDoc?: Y.Doc) {
    this.delayMs = Math.max(5000, Math.min(60000, delayMs)); // Clamp to 5-60s
    this.delayedDoc = delayedDoc ?? new Y.Doc();
    this.ownsDelayedDoc = delayedDoc === undefined;

    // Tick every 100ms to advance the spectator cursor
    this.tickInterval = setInterval(() => this.tick(), 100);

    logger.debug('SpectatorDelay initialized', { delayMs: this.delayMs });
  }

  /**
   * Add an incoming Yjs update to the buffer (called on every doc change).
   */
  addUpdate(update: Uint8Array): void {
    this.buffer.push({
      update,
      timestamp: Date.now(),
    });
  }

  /**
   * Tick: apply updates older than now - delayMs to the delayed document.
   */
  private tick(): void {
    const cutoff = Date.now() - this.delayMs;

    // Find all updates that are ready to be applied
    let applyCount = 0;
    while (this.lastAppliedIndex < this.buffer.length) {
      const entry = this.buffer[this.lastAppliedIndex];
      if (entry.timestamp <= cutoff) {
        try {
          Y.applyUpdate(this.delayedDoc, entry.update);
        } catch (err) {
          logger.error('Failed to apply delayed update', { error: (err as Error).message });
        }
        this.lastAppliedIndex++;
        applyCount++;
      } else {
        break; // Remaining updates are still in the delay window
      }
    }

    // Prune old applied updates from the buffer
    if (this.lastAppliedIndex > 1000) {
      this.buffer.splice(0, this.lastAppliedIndex);
      this.lastAppliedIndex = 0;
    }
  }

  /**
   * Get the delayed Y.Doc for spectator connections.
   */
  getDelayedDoc(): Y.Doc {
    return this.delayedDoc;
  }

  /**
   * Get the current delay progress for a spectator joining.
   * Returns: { totalDelayMs, remainingMs }
   */
  getDelayProgress(): { totalDelayMs: number; remainingMs: number } {
    const now = Date.now();
    if (this.buffer.length === 0) {
      return { totalDelayMs: this.delayMs, remainingMs: 0 };
    }

    const newest = this.buffer[this.buffer.length - 1];
    const elapsed = now - newest.timestamp;
    const remaining = Math.max(0, this.delayMs - elapsed);

    return { totalDelayMs: this.delayMs, remainingMs: remaining };
  }

  /**
   * Get the current spectator document state as a Uint8Array
   * for initial sync when a spectator joins.
   */
  getEncodedState(): Uint8Array {
    return Y.encodeStateAsUpdate(this.delayedDoc);
  }

  /**
   * Clean up resources.
   */
  destroy(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    // Only tear down the delayed doc if we created it. A caller-supplied doc is
    // registered in y-websocket's docs map and outlives this instance.
    if (this.ownsDelayedDoc) {
      this.delayedDoc.destroy();
    }
    this.buffer = [];
    this.lastAppliedIndex = 0;
  }
}
