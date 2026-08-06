import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import type { RoomType } from '@kodepad/shared';
import { apiPost } from '../services/api';

const ROOM_TYPES: Array<{ type: RoomType; label: string; description: string; icon: string; disabled?: boolean }> = [
  { type: 'public', label: 'Public', description: 'Anyone can discover and join', icon: '◇' },
  { type: 'private', label: 'Private', description: 'Invite-only, not listed', icon: '◆' },
  { type: 'college', label: 'College', description: 'College-verified members only', icon: '◇', disabled: true },
  { type: 'challenge', label: 'Challenge', description: 'Timer + interview mode', icon: '⚡', disabled: true },
  { type: 'showcase', label: 'Showcase', description: 'Published tutorial', icon: '▸', disabled: true },
];

const LANGUAGES = [
  { value: 'python', label: 'Python', color: 'text-green-400' },
  { value: 'javascript', label: 'JavaScript', color: 'text-yellow-400' },
  { value: 'typescript', label: 'TypeScript', color: 'text-blue-400' },
  { value: 'cpp', label: 'C++', color: 'text-purple-400' },
  { value: 'java', label: 'Java', color: 'text-red-400' },
  { value: 'go', label: 'Go', color: 'text-cyan-400' },
  { value: 'rust', label: 'Rust', color: 'text-orange-400' },
  { value: 'ruby', label: 'Ruby', color: 'text-red-400' },
  { value: 'php', label: 'PHP', color: 'text-indigo-400' },
  { value: 'csharp', label: 'C#', color: 'text-green-400' },
];

export default function CreateRoomPage() {
  const navigate = useNavigate();
  const { isSignedIn } = useAuth();
  const [title, setTitle] = useState('');
  const [roomType, setRoomType] = useState<RoomType>('public');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('python');
  const [tags, setTags] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isSignedIn) {
    navigate('/sign-in');
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;

    setSubmitting(true);
    setError(null);

    try {
      const data = await apiPost<{ nanoid: string }>('/rooms', {
        title: title.trim(),
        room_type: roomType,
        description: description.trim() || undefined,
        language,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      });
      navigate(`/room/${data.nanoid}`);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to create room');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full items-start justify-center overflow-y-auto">
      <div className="w-full max-w-lg px-4 pt-10 pb-16">
        {/* Page header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold tracking-tight text-white">Create a Room</h1>
          <p className="mt-1 text-sm text-surface-500">
            Set up a new collaborative coding space
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* ── Title ── */}
          <div>
            <label htmlFor="title" className="mb-1.5 block text-sm font-medium text-surface-300">
              Title <span className="text-error">*</span>
            </label>
            <input
              id="title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="My Coding Room"
              required
              className="w-full rounded-xl border border-surface-700/60 bg-surface-900/80 px-3.5 py-2.5 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
          </div>

          {/* ── Room Type ── */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-surface-300">Room Type</label>
            <div className="grid grid-cols-2 gap-2">
              {ROOM_TYPES.map((rt) => (
                <button
                  key={rt.type}
                  type="button"
                  disabled={rt.disabled}
                  onClick={() => setRoomType(rt.type)}
                  className={`rounded-xl border p-3.5 text-left transition-all ${
                    roomType === rt.type
                      ? 'border-brand-500/50 bg-brand-500/10 ring-1 ring-brand-500/30'
                      : 'border-surface-700/50 bg-surface-900/60 hover:border-surface-600/60'
                  } ${rt.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-surface-400">{rt.icon}</span>
                    <span className="text-sm font-medium text-white">{rt.label}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-surface-500">{rt.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* ── Description ── */}
          <div>
            <label htmlFor="description" className="mb-1.5 block text-sm font-medium text-surface-300">
              Description
            </label>
            <textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What are you working on?"
              rows={3}
              className="w-full resize-none rounded-xl border border-surface-700/60 bg-surface-900/80 px-3.5 py-2.5 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
          </div>

          {/* ── Language ── */}
          <div>
            <label htmlFor="language" className="mb-1.5 block text-sm font-medium text-surface-300">
              Default Language
            </label>
            <div className="relative">
              <select
                id="language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full appearance-none rounded-xl border border-surface-700/60 bg-surface-900/80 px-3.5 py-2.5 text-sm text-white outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.value} value={lang.value}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <svg className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-surface-500" viewBox="0 0 16 16" fill="none">
                <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>

          {/* ── Tags ── */}
          <div>
            <label htmlFor="tags" className="mb-1.5 block text-sm font-medium text-surface-300">
              Tags
            </label>
            <input
              id="tags"
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="react, tutorial, beginner (comma-separated)"
              className="w-full rounded-xl border border-surface-700/60 bg-surface-900/80 px-3.5 py-2.5 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
          </div>

          {/* ── Error ── */}
          {error && (
            <div className="rounded-xl border border-error/20 bg-error/5 px-4 py-3 text-sm text-error">
              {error}
            </div>
          )}

          {/* ── Submit ── */}
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-50 transition-all active:scale-[0.98]"
          >
            {submitting ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.3" />
                  <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                Creating...
              </>
            ) : (
              'Create Room'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
