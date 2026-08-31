-- Kodepad Migration 013: one snapshot row per room
--
-- `room_snapshots` is a latest-state cache: a room's doc is restored from the
-- newest row and nothing reads the older ones. The write path used
-- `.upsert({ room_id, ydoc_state, created_at })`, but with no unique constraint
-- on `room_id` there was nothing to conflict on, so every upsert inserted. A
-- live room writes one snapshot a minute plus one per teardown, each carrying a
-- full BYTEA encoding of the document, so the table grew without bound and the
-- restore query had to sort a longer history on every room open.
--
-- Collapsing to one row per room makes the upsert an in-place update. History is
-- not lost in any sense that mattered: replay comes from `recording_segments`,
-- not from these rows.

-- Keep the newest snapshot per room; the rest are unreachable by the restore
-- query and must go before a unique constraint can exist.
DELETE FROM room_snapshots s
 USING room_snapshots newer
 WHERE s.room_id = newer.room_id
   AND (newer.created_at, newer.id) > (s.created_at, s.id);

ALTER TABLE room_snapshots
  ADD CONSTRAINT room_snapshots_room_id_key UNIQUE (room_id);

-- (room_id, created_at DESC) existed to make "newest snapshot for this room" a
-- cheap read. With one row per room the unique constraint's own index serves
-- that lookup, so the wider index is redundant write cost on a BYTEA-heavy table.
DROP INDEX IF EXISTS idx_room_snapshots_room_time;
