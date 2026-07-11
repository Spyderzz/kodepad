import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import type { RoomType } from '@kodepad/shared';
import { apiPost } from '../services/api';

const ROOM_TYPES: Array<{ type: RoomType; label: string; description: string; disabled?: boolean }> = [
  { type: 'public', label: 'Public', description: 'Anyone can discover and join' },
  { type: 'private', label: 'Private', description: 'Invite-only, not listed' },
  { type: 'college', label: 'College', description: 'College-verified members only', disabled: true },
  { type: 'challenge', label: 'Challenge', description: 'Timer + interview mode', disabled: true },
  { type: 'showcase', label: 'Showcase', description: 'Published tutorial', disabled: true },
];

const LANGUAGES = [
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'php', label: 'PHP' },
  { value: 'csharp', label: 'C#' },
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

  // Redirect anonymous to sign-in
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
      const data = await apiPost('/rooms', {
        title: title.trim(),
        room_type: roomType,
        description: description.trim() || undefined,
        language,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });

      navigate(`/room/${data.nanoid}`);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to create room');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full items-start justify-center overflow-y-auto px-4 pt-12">
      <div className="w-full max-w-lg">
        <h1 className="mb-6 text-2xl font-bold text-white">Create a Room</h1>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Title */}
          <div>
            <label htmlFor="title" className="mb-1.5 block text-sm font-medium text-surface-300">
              Title *
            </label>
            <input
              id="title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="My Coding Room"
              required
              className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-white placeholder-surface-500 focus:border-brand-500 focus:outline-none transition-colors"
            />
          </div>

          {/* Room Type */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-surface-300">Room Type *</label>
            <div className="grid grid-cols-2 gap-2">
              {ROOM_TYPES.map((rt) => (
                <button
                  key={rt.type}
                  type="button"
                  disabled={rt.disabled}
                  onClick={() => setRoomType(rt.type)}
                  className={`rounded-lg border p-3 text-left transition-all ${
                    roomType === rt.type
                      ? 'border-brand-500 bg-brand-900/20'
                      : 'border-surface-700 bg-surface-900 hover:border-surface-600'
                  } ${rt.disabled ? 'cursor-not-allowed opacity-40' : ''}`}
                >
                  <div className="text-sm font-medium text-white">{rt.label}</div>
                  <div className="mt-0.5 text-xs text-surface-400">{rt.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Description */}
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
              className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-white placeholder-surface-500 focus:border-brand-500 focus:outline-none transition-colors resize-none"
            />
          </div>

          {/* Language */}
          <div>
            <label htmlFor="language" className="mb-1.5 block text-sm font-medium text-surface-300">
              Language
            </label>
            <select
              id="language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-white focus:border-brand-500 focus:outline-none transition-colors"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.value} value={lang.value}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          {/* Tags */}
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
              className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-white placeholder-surface-500 focus:border-brand-500 focus:outline-none transition-colors"
            />
          </div>

          {/* Error */}
          {error && (
            <div className="rounded-lg bg-red-900/20 p-3 text-sm text-red-400">
              {error}
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="w-full rounded-lg bg-brand-600 px-4 py-2.5 font-medium text-white hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Creating...' : 'Create Room'}
          </button>
        </form>
      </div>
    </div>
  );
}
