/**
 * Room State Manager — Yjs document state per room
 *
 * Extracted from yjsHandler to break the y-websocket import chain.
 * This module only depends on `yjs` — not y-websocket — so it can
 * be safely imported by services and tests that don't need WS relay.
 */
import { Y } from '../lib/yjs.js';

// ─── Types ──────────────────────────────────────────────────────

export interface RoomInfo {
  id: string;
  owner_id: string;
  spectator_delay: number;
}

export interface RoomState {
  info: RoomInfo;
  yDoc: Y.Doc;
}

// ─── State Map ─────────────────────────────────────────────────

const roomStates = new Map<string, RoomState>();

export function getRoomState(roomNanoid: string): RoomState | undefined {
  return roomStates.get(roomNanoid);
}

export function setRoomState(roomNanoid: string, state: RoomState): void {
  roomStates.set(roomNanoid, state);
}

export function deleteRoomState(roomNanoid: string): void {
  roomStates.delete(roomNanoid);
}

export function getAllRoomStates(): Map<string, RoomState> {
  return roomStates;
}
