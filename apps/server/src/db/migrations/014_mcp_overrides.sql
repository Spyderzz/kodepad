-- Migration: 014_mcp_overrides.sql
-- Adds mcp_overrides JSONB column to rooms table for per-room MCP server registration.
-- Each entry in the array: { name, url, transport, enabled }

ALTER TABLE rooms ADD COLUMN mcp_overrides JSONB DEFAULT '[]';

COMMENT ON COLUMN rooms.mcp_overrides IS
  'User-registered MCP servers for this room. Each entry: { name, url, transport, enabled }';
