import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiPost } from '../../services/api';

interface CreateShowcaseModalProps {
  roomNanoid: string;
  onClose: () => void;
}

export function CreateShowcaseModal({ roomNanoid, onClose }: CreateShowcaseModalProps) {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const showcase = await apiPost<{ slug: string }>(`/rooms/${roomNanoid}/showcase`, {
        title,
        description,
      });
      navigate(`/showcase/${showcase.slug}?edit=true`);
    } catch (err) {
      setError((err as Error).message || 'Failed to create showcase');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
      <div className="w-full max-w-md bg-surface-900 border border-surface-700 rounded-xl overflow-hidden animate-scale-in">
        <div className="p-4 border-b border-surface-700 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Publish as Showcase</h3>
          <button onClick={onClose} className="p-1 text-surface-400 hover:text-white transition-colors">✕</button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-surface-400">Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Building a REST API in 10 minutes"
              required
              className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-surface-400">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="What will viewers learn?"
              className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
          </div>

          {error && (
            <p className="text-xs text-error">{error}</p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl bg-surface-800/80 px-4 py-2 text-sm font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !title.trim()}
              className="flex-1 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50 transition-all active:scale-[0.98]"
            >
              {submitting ? 'Creating...' : 'Create Showcase'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}