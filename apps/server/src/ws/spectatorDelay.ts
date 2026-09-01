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
 * - Ticking runs only while the buffer holds something the delayed doc has not
 *   caught up to yet, so an idle room costs nothing
 */
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import { logger } from '../lib/logger.js';

interface BufferedUpdate {
  update: Uint8Array;
  timestamp: number;
}

interface BufferedAwareness {
  update: Uint8Array;
  origin: unknown;
  timestamp: number;
}

/** How often the delayed doc advances while the buffer has work in it. */
const TICK_MS = 100;

/**
 * Applied entries the buffer may hold before a tick compacts it.
 *
 * This was 1,000. Pruning is the only thing that frees an update once it has been
 * applied, so a room editing at a modest pace -- a couple of hundred updates an
 * hour -- never reached the threshold and held every update it had ever received
 * in server RAM for as long as it stayed open.
 */
const PRUNE_AFTER_APPLIED = 50;

/** How long an already-applied entry may sit in the buffer before a tick drops it. */
const PRUNE_AFTER_MS = 15_000;

export class SpectatorDelay {
  private delayMs: number;
  private buffer: BufferedUpdate[] = [];
  private awarenessBuffer: BufferedAwareness[] = [];
  private awarenessLastAppliedIndex: number = 0;
  private liveAwareness: awarenessProtocol.Awareness | null = null;
  private delayedAwareness: awarenessProtocol.Awareness | null = null;
  private awarenessChangeHandler: ((changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => void) | null = null;
  private delayedDoc: Y.Doc;
  private ownsDelayedDoc: boolean;
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private lastAppliedIndex: number = 0;
  private destroyed: boolean = false;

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

    // No interval yet: there is nothing to advance until an update arrives, and a
    // room that is never edited used to pay a timer every 100ms for its whole life.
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
    this.startTicking();
  }

  /**
   * Subscribe to a live doc's awareness so that updates are mirrored to a
   * delayed doc's awareness with the same delay. Without this, the delayed
   * doc's awareness holds only spectators connected to it and never carries
   * collaborator cursors/selections through the delay window.
   */
  attachAwarenessRelay(
    live: awarenessProtocol.Awareness,
    delayed: awarenessProtocol.Awareness,
  ): void {
    this.liveAwareness = live;
    this.delayedAwareness = delayed;

    this.awarenessChangeHandler = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      const changedClients = added.concat(updated, removed);
      if (changedClients.length === 0) return;
      const update = awarenessProtocol.encodeAwarenessUpdate(live, changedClients);
      this.awarenessBuffer.push({ update, origin, timestamp: Date.now() });
      this.startTicking();
    };

    live.on('update', this.awarenessChangeHandler);
  }

  /** Begin advancing the delayed doc, unless that is already happening. */
  private startTicking(): void {
    if (this.destroyed || this.tickInterval) return;
    this.tickInterval = setInterval(() => this.tick(), TICK_MS);
  }

  /** Stop advancing the delayed doc until the next update arrives. */
  private stopTicking(): void {
    if (!this.tickInterval) return;
    clearInterval(this.tickInterval);
    this.tickInterval = null;
  }

  /**
   * Drop entries the delayed doc has already caught up to.
   *
   * An applied entry is never read again, so holding one is pure cost. Compacting
   * is batched rather than done every tick -- either enough of them have piled up
   * or the oldest has sat there long enough -- so a busy room is not paying for an
   * array splice ten times a second.
   */
  private pruneApplied(now: number): void {
    if (this.lastAppliedIndex === 0) return;

    const oldest = this.buffer[0];
    const stale = now - oldest.timestamp > this.delayMs + PRUNE_AFTER_MS;

    if (this.lastAppliedIndex > PRUNE_AFTER_APPLIED || stale) {
      this.buffer.splice(0, this.lastAppliedIndex);
      this.lastAppliedIndex = 0;
    }
  }

  /**
   * Tick: apply updates older than now - delayMs to the delayed document.
   */
  private tick(): void {
    const now = Date.now();
    const cutoff = now - this.delayMs;

    // Find all updates that are ready to be applied
    while (this.lastAppliedIndex < this.buffer.length) {
      const entry = this.buffer[this.lastAppliedIndex];
      if (entry.timestamp <= cutoff) {
        try {
          Y.applyUpdate(this.delayedDoc, entry.update);
        } catch (err) {
          logger.error('Failed to apply delayed update', { error: (err as Error).message });
        }
        this.lastAppliedIndex++;
      } else {
        break; // Remaining updates are still in the delay window
      }
    }

    // Apply any awareness updates that are also past the delay window so
    // spectators see collaborators' cursors/selections at the same point in
    // the delay as the code they point at.
    if (this.delayedAwareness) {
      while (this.awarenessLastAppliedIndex < this.awarenessBuffer.length) {
        const aEntry = this.awarenessBuffer[this.awarenessLastAppliedIndex];
        if (aEntry.timestamp <= cutoff) {
          try {
            awarenessProtocol.applyAwarenessUpdate(
              this.delayedAwareness,
              aEntry.update,
              aEntry.origin,
            );
          } catch (err) {
            logger.error('Failed to apply delayed awareness update', { error: (err as Error).message });
          }
          this.awarenessLastAppliedIndex++;
        } else {
          break;
        }
      }
    }

    if (this.lastAppliedIndex >= this.buffer.length
      && this.awarenessLastAppliedIndex >= this.awarenessBuffer.length) {
      // The delayed doc has caught up, so everything left is history. Drop it and
      // stand down; `addUpdate` starts the timer again when there is work for it.
      this.buffer = [];
      this.lastAppliedIndex = 0;
      this.awarenessBuffer = [];
      this.awarenessLastAppliedIndex = 0;
      this.stopTicking();
      return;
    }

    try {
      this.pruneApplied(now);
    } catch (err) {
      logger.error('Failed to prune applied spectator buffer', { error: (err as Error).message });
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
    // Set before stopping so a queued `addUpdate` cannot restart the timer.
    this.destroyed = true;
    this.stopTicking();
    if (this.liveAwareness && this.awarenessChangeHandler) {
      this.liveAwareness.off('update', this.awarenessChangeHandler);
    }
    this.liveAwareness = null;
    this.delayedAwareness = null;
    this.awarenessChangeHandler = null;
    this.awarenessBuffer = [];
    this.awarenessLastAppliedIndex = 0;
    // Only tear down the delayed doc if we created it. A caller-supplied doc is
    // registered in y-websocket's docs map and outlives this instance.
    if (this.ownsDelayedDoc) {
      this.delayedDoc.destroy();
    }
    this.buffer = [];
    this.lastAppliedIndex = 0;
  }
}
