import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { apiGet, apiPost, apiDelete, apiPatch, getSessionToken } from '../../services/api';
import { GitHubImport } from './GitHubImport';

interface RoomSettingsPanelProps {
  roomNanoid: string;
  isOwner?: boolean;
  onOpenShowcaseModal: () => void;
  onCloseRoom?: () => void;
}

interface RoomMcpServer {
  name: string;
  url: string;
  transport: string;
  enabled: boolean;
}

interface RoomInvite {
  code: string;
  role: string;
  max_uses: number;
  use_count: number;
  expires_at: string;
}

export function RoomSettingsPanel({ roomNanoid, isOwner = true, onOpenShowcaseModal, onCloseRoom }: RoomSettingsPanelProps) {
  const { isSignedIn } = useAuth();

  // Invite states
  const [invites, setInvites] = useState<RoomInvite[]>([]);
  const [inviteRole, setInviteRole] = useState<'collaborator' | 'spectator'>('collaborator');
  const [maxUses, setMaxUses] = useState<number>(0);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteCopied, setInviteCopied] = useState<string | null>(null);

  // MCP Servers states
  const [mcpServers, setMcpServers] = useState<RoomMcpServer[]>([]);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [newMcpName, setNewMcpName] = useState('');
  const [newMcpUrl, setNewMcpUrl] = useState('');
  const [newMcpTransport, setNewMcpTransport] = useState<'http' | 'sse'>('http');
  const [addingMcp, setAddingMcp] = useState(false);

  // Status & PDF states
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Load Room MCP Servers
  const loadMcpServers = useCallback(async () => {
    if (!isSignedIn) return;
    setMcpLoading(true);
    try {
      const data = await apiGet<RoomMcpServer[]>(`/rooms/${roomNanoid}/mcp-servers`);
      setMcpServers(data ?? []);
    } catch {
      // Ignored if feature gate disabled or user is spectator
    } finally {
      setMcpLoading(false);
    }
  }, [isSignedIn, roomNanoid]);

  useEffect(() => {
    loadMcpServers();
  }, [loadMcpServers]);

  // Create room invite
  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setCreatingInvite(true);
    setStatusMessage(null);
    try {
      const result = await apiPost<RoomInvite>(`/rooms/${roomNanoid}/invites`, {
        role: inviteRole,
        max_uses: maxUses > 0 ? maxUses : undefined,
      });
      setInvites((prev) => [result, ...prev]);
      setStatusMessage({ type: 'success', text: `Invite code created: ${result.code}` });
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message || 'Failed to generate invite' });
    } finally {
      setCreatingInvite(false);
    }
  }

  function handleCopyInvite(code: string) {
    const inviteUrl = `${window.location.origin}/join/${code}`;
    navigator.clipboard.writeText(inviteUrl);
    setInviteCopied(code);
    setTimeout(() => setInviteCopied(null), 2000);
  }

  // Register custom room MCP server
  async function handleAddMcpServer(e: React.FormEvent) {
    e.preventDefault();
    if (!newMcpName.trim() || !newMcpUrl.trim()) return;
    setAddingMcp(true);
    setStatusMessage(null);
    try {
      await apiPost(`/rooms/${roomNanoid}/mcp-servers`, {
        name: newMcpName.trim(),
        url: newMcpUrl.trim(),
        transport: newMcpTransport,
      });
      setNewMcpName('');
      setNewMcpUrl('');
      await loadMcpServers();
      setStatusMessage({ type: 'success', text: 'Custom MCP server registered' });
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message || 'Failed to register server' });
    } finally {
      setAddingMcp(false);
    }
  }

  async function handleDeleteMcp(name: string) {
    try {
      await apiDelete(`/rooms/${roomNanoid}/mcp-servers/${encodeURIComponent(name)}`);
      await loadMcpServers();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message || 'Failed to delete server' });
    }
  }

  async function handleToggleMcp(name: string, currentEnabled: boolean) {
    try {
      await apiPatch(`/rooms/${roomNanoid}/mcp-servers/${encodeURIComponent(name)}`, {
        enabled: !currentEnabled,
      });
      await loadMcpServers();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message || 'Failed to toggle server' });
    }
  }

  // Download Academic Integrity PDF
  async function handleDownloadPdf() {
    setDownloadingPdf(true);
    setStatusMessage(null);
    try {
      const token = await getSessionToken();
      const res = await fetch(`/api/v1/rooms/${roomNanoid}/ai-report?format=pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `academic-ai-report-${roomNanoid.slice(0, 8)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message || 'Failed to download report' });
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto space-y-4 p-3 text-xs">
      {statusMessage && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs ${
            statusMessage.type === 'success'
              ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-400'
              : 'border-red-500/20 bg-red-500/5 text-red-400'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* ─── 1. GitHub Import ───────────────────────────────────── */}
      <GitHubImport nanoid={roomNanoid} />

      {/* ─── 2. Shareable Invite Links ─────────────────────────── */}
      <div className="rounded-xl border border-surface-800/80 bg-surface-900/60 p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-surface-400">🔗</span>
            <span className="font-semibold text-white">Collaboration Invites</span>
          </div>
        </div>
        <p className="text-[11px] text-surface-400">
          Generate high-entropy 16-character invite codes for collaborators or spectators.
        </p>

        {isOwner && (
          <form onSubmit={handleCreateInvite} className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'collaborator' | 'spectator')}
                className="rounded-lg border border-surface-700 bg-surface-800 px-2 py-1.5 text-xs text-white outline-none"
              >
                <option value="collaborator">Collaborator (Edit)</option>
                <option value="spectator">Spectator (Read-Only)</option>
              </select>
              <input
                type="number"
                min="0"
                value={maxUses || ''}
                onChange={(e) => setMaxUses(parseInt(e.target.value) || 0)}
                placeholder="Unlimited uses"
                className="rounded-lg border border-surface-700 bg-surface-800 px-2 py-1.5 text-xs text-white outline-none placeholder-surface-500"
              />
            </div>
            <button
              type="submit"
              disabled={creatingInvite}
              className="w-full rounded-lg bg-blue-600 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
            >
              {creatingInvite ? 'Generating...' : 'Generate Invite Link'}
            </button>
          </form>
        )}

        {invites.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {invites.map((inv) => (
              <div
                key={inv.code}
                className="flex items-center justify-between rounded-lg bg-surface-800/80 p-2 font-mono text-[11px]"
              >
                <div>
                  <span className="text-blue-400">{inv.code}</span>
                  <span className="ml-2 text-surface-500 text-[10px]">({inv.role})</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyInvite(inv.code)}
                  className="rounded bg-surface-700 px-2 py-0.5 text-[10px] text-surface-200 hover:text-white"
                >
                  {inviteCopied === inv.code ? 'Copied!' : 'Copy Link'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── 3. Room Custom MCP Tool Servers ───────────────────── */}
      <div className="rounded-xl border border-surface-800/80 bg-surface-900/60 p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-blue-400">⚡</span>
            <span className="font-semibold text-white">Custom MCP Servers</span>
          </div>
          <span className="rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-400 font-mono">
            {mcpServers.length} Custom
          </span>
        </div>
        <p className="text-[11px] text-surface-400">
          Mount custom Model Context Protocol HTTP/SSE tool endpoints for this room.
        </p>

        {mcpServers.length > 0 && (
          <div className="space-y-2">
            {mcpServers.map((srv) => (
              <div
                key={srv.name}
                className="flex items-center justify-between rounded-lg border border-surface-800 bg-surface-800/50 p-2"
              >
                <div>
                  <div className="font-mono text-xs font-semibold text-white">{srv.name}</div>
                  <div className="text-[10px] text-surface-400 font-mono truncate max-w-[180px]">{srv.url}</div>
                </div>
                {isOwner && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleMcp(srv.name, srv.enabled)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-mono ${
                        srv.enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-surface-700 text-surface-400'
                      }`}
                    >
                      {srv.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMcp(srv.name)}
                      className="rounded p-1 text-surface-400 hover:text-red-400"
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {isOwner && (
          <form onSubmit={handleAddMcpServer} className="space-y-2 pt-1 border-t border-surface-800/80">
            <input
              type="text"
              value={newMcpName}
              onChange={(e) => setNewMcpName(e.target.value)}
              placeholder="Server name (e.g. database-mcp)"
              className="w-full rounded-lg border border-surface-700 bg-surface-800 px-2 py-1.5 text-xs text-white outline-none placeholder-surface-500"
            />
            <input
              type="url"
              value={newMcpUrl}
              onChange={(e) => setNewMcpUrl(e.target.value)}
              placeholder="https://example.com/mcp"
              className="w-full rounded-lg border border-surface-700 bg-surface-800 px-2 py-1.5 text-xs text-white outline-none placeholder-surface-500"
            />
            <div className="flex gap-2">
              <select
                value={newMcpTransport}
                onChange={(e) => setNewMcpTransport(e.target.value as 'http' | 'sse')}
                className="rounded-lg border border-surface-700 bg-surface-800 px-2 py-1.5 text-xs text-white outline-none"
              >
                <option value="http">HTTP Transport</option>
                <option value="sse">SSE Stream Transport</option>
              </select>
              <button
                type="submit"
                disabled={addingMcp || !newMcpName.trim() || !newMcpUrl.trim()}
                className="flex-1 rounded-lg bg-surface-700 py-1.5 text-xs font-medium text-white hover:bg-surface-600 disabled:opacity-50 transition-colors"
              >
                {addingMcp ? 'Adding...' : '+ Register Server'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ─── 4. Academic AI Transparency Report ───────────────── */}
      <div className="rounded-xl border border-surface-800/80 bg-surface-900/60 p-3.5 space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-emerald-400">📄</span>
          <span className="font-semibold text-white">Academic Integrity Report</span>
        </div>
        <p className="text-[11px] text-surface-400">
          Export verifiable audit log of AI suggestions, MCP tool calls, and accepted code diffs in PDF.
        </p>
        <button
          onClick={handleDownloadPdf}
          disabled={downloadingPdf}
          className="w-full rounded-lg border border-surface-700 bg-surface-800 py-2 text-xs font-medium text-surface-200 hover:bg-surface-700 hover:text-white disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
        >
          <svg className="h-3.5 w-3.5 text-emerald-400" viewBox="0 0 16 16" fill="none">
            <path d="M8 2v8m0 0l-3-3m3 3l3-3M3 13h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{downloadingPdf ? 'Compiling PDF...' : 'Download AI Report (PDF)'}</span>
        </button>
      </div>

      {/* ─── 5. Showcase Tutorial ─────────────────────────────── */}
      <div className="rounded-xl border border-surface-800/80 bg-surface-900/60 p-3.5 space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-purple-400">📼</span>
          <span className="font-semibold text-white">Showcase & Tutorials</span>
        </div>
        <p className="text-[11px] text-surface-400">
          Publish recorded session timeline with annotations as a public interactive tutorial.
        </p>
        <button
          onClick={onOpenShowcaseModal}
          className="w-full rounded-lg bg-surface-800/90 py-2 text-xs font-medium text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
        >
          Publish Recording as Showcase →
        </button>
      </div>

      {/* ─── 6. Danger Zone ──────────────────────────────────── */}
      {isOwner && onCloseRoom && (
        <div className="rounded-xl border border-rose-500/25 bg-rose-950/20 p-3.5 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-rose-400">⚠️</span>
            <span className="font-semibold text-white text-xs">Danger Zone</span>
          </div>
          <p className="text-[11px] text-surface-400">
            Permanently close this room. All participants will be disconnected and this room will no longer accept edits.
          </p>
          <button
            type="button"
            onClick={onCloseRoom}
            className="w-full rounded-lg border border-rose-500/30 bg-rose-500/20 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/30 hover:text-rose-200 transition-colors"
          >
            Close Room Permanently
          </button>
        </div>
      )}
    </div>
  );
}
