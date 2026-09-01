-- Kodepad Migration 014: atomic room creation RPC
--
-- `POST /api/v1/rooms` previously inserted a `rooms` row and an owner row in
-- `room_members` as two separate Supabase PostgREST calls. The route tried to
-- roll back by deleting the room on failure, but the rollback itself was just
-- another call that could fail. A process kill or network drop between the
-- two inserts left the room with no owner row, which `verifyOwnership` then
-- couldn't find and reported as 403.
--
-- The RPC wraps both inserts in a single PL/pgSQL function so they share a
-- transaction. Either the room is created with its owner in one shot, or
-- neither row exists.

CREATE OR REPLACE FUNCTION create_room_with_owner(
  p_nanoid TEXT,
  p_title TEXT,
  p_description TEXT,
  p_room_type TEXT,
  p_language TEXT,
  p_tags TEXT[],
  p_owner_id UUID,
  p_spectator_delay INTEGER DEFAULT 0,
  p_is_live BOOLEAN DEFAULT true
) RETURNS rooms
LANGUAGE plpgsql
AS $$
DECLARE
  v_room rooms;
BEGIN
  INSERT INTO rooms (
    nanoid, title, description, room_type, language, tags,
    owner_id, spectator_delay, is_live
  ) VALUES (
    p_nanoid, p_title, p_description, p_room_type, p_language, p_tags,
    p_owner_id, p_spectator_delay, p_is_live
  )
  RETURNING * INTO v_room;

  INSERT INTO room_members (room_id, user_id, role)
  VALUES (v_room.id, p_owner_id, 'owner');

  RETURN v_room;
END;
$$;
