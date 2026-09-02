import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import * as Y from 'yjs';
import { apiGet, apiPost, apiPatch, apiDelete } from '../services/api';
import { useRecording } from '../hooks/useRecording';
import { AnnotationsSidebar } from '../components/showcase/AnnotationsSidebar';
import MonacoEditor from '../components/editor/MonacoEditor';
import type { ShowcaseWithAnnotations, ShowcaseAnnotation } from '@kodepad/shared';

// The public GET /showcases/:slug returns an unpublished showcase only to its creator.
// In edit mode, a successful load for an unpublished showcase implies ownership.
const isPreviewUnpublished = (showcase: ShowcaseWithAnnotations | null, editMode: boolean): boolean =>
  !!showcase && !showcase.is_published && editMode;

// How much recording either side of the playhead the replay doc is built from,
// and how far the playhead may drift before we rebuild. Reloading at half the
// window keeps at least RELOAD_AFTER_MS of lookahead buffered at all times.
const REPLAY_WINDOW_MS = 30_000;
const RELOAD_AFTER_MS = REPLAY_WINDOW_MS / 2;

// Reused timeline control — compact version without full-width bar
function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? h + ':' : ''}${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function ShowcasePage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const isEditMode = searchParams.get('edit') === 'true';

  const [showcase, setShowcase] = useState<ShowcaseWithAnnotations | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Replay state
  const [playbackDoc, setPlaybackDoc] = useState<Y.Doc | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const animationRef = useRef<number | undefined>(undefined);
  const docRef = useRef<Y.Doc | null>(null);
  // Playhead position the replay window was last built around. -Infinity so the
  // first drift check always loads a window.
  const lastLoadedRef = useRef<number>(Number.NEGATIVE_INFINITY);

  // Determine if we're the owner viewing an unpublished showcase (edit mode only)
  const isOwner = isPreviewUnpublished(showcase, isEditMode);

  // Use recording hook for segment loading
  const { meta, replayRange } = useRecording(showcase?.room_nanoid ?? '');

  // ── Load showcase ───────────────────────────────────────────
  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    apiGet<ShowcaseWithAnnotations>(`/showcases/${slug}`)
      .then((data) => {
        setShowcase(data);
      })
      .catch((err) => {
        setError(err.message || 'Showcase not found');
      })
      .finally(() => setLoading(false));
  }, [slug]);

  // ── Set duration from recording meta once available ─────────
  useEffect(() => {
    if (meta?.duration_ms) setDuration(meta.duration_ms);
  }, [meta]);

  // ── Rebuild the replay doc around a timestamp ───────────────
  const loadRange = useCallback((time: number) => {
    lastLoadedRef.current = time;
    replayRange(Math.max(0, time - REPLAY_WINDOW_MS), time + REPLAY_WINDOW_MS)
      .then((doc) => {
        if (doc) {
          docRef.current = doc;
          setPlaybackDoc(doc);
        }
      })
      .catch(() => {
        // Replay range load failed
      });
  }, [replayRange]);

  // ── Scrub / jump: move the playhead and rebuild immediately ─
  const handleScrub = useCallback((time: number) => {
    setCurrentTime(time);
    loadRange(time);
  }, [loadRange]);

  // ── Playback loop ───────────────────────────────────────────
  // Advances the clock from real elapsed time, so playback stays accurate
  // regardless of frame rate. The updater is pure — it neither fetches nor
  // calls another setter; rebuilding the doc is the drift effect's job, which
  // costs one rebuild per RELOAD_AFTER_MS instead of one per frame.
  useEffect(() => {
    if (!isPlaying) return;
    let last = performance.now();
    const step = (now: number) => {
      const elapsed = (now - last) * playbackSpeed;
      last = now;
      setCurrentTime((prev) => {
        const next = Math.round(prev + elapsed);
        return duration > 0 ? Math.min(next, duration) : next;
      });
      animationRef.current = requestAnimationFrame(step);
    };
    animationRef.current = requestAnimationFrame(step);
    return () => { if (animationRef.current) cancelAnimationFrame(animationRef.current); };
  }, [isPlaying, playbackSpeed, duration]);

  // ── Stop at the end of the recording ────────────────────────
  useEffect(() => {
    if (isPlaying && duration > 0 && currentTime >= duration) setIsPlaying(false);
  }, [isPlaying, currentTime, duration]);

  // ── Refresh the replay window once the playhead drifts out ──
  useEffect(() => {
    if (!isPlaying) return;
    if (Math.abs(currentTime - lastLoadedRef.current) < RELOAD_AFTER_MS) return;
    loadRange(currentTime);
  }, [isPlaying, currentTime, loadRange]);

  // ── Jump to annotation ──────────────────────────────────────
  const handleJumpTo = handleScrub;

  // ── Add annotation (owner, edit mode) ───────────────────────
  const [annotationLabel, setAnnotationLabel] = useState('');
  const [annotationMarkdown, setAnnotationMarkdown] = useState('');
  const [addingAnnotation, setAddingAnnotation] = useState(false);

  const handleAddAnnotation = async () => {
    if (!showcase || !annotationLabel.trim()) return;
    setAddingAnnotation(true);
    try {
      const ann = await apiPost<ShowcaseAnnotation>(`/showcases/${slug}/annotations`, {
        segment_index: 0,
        timestamp_offset_ms: currentTime,
        label: annotationLabel,
        markdown: annotationMarkdown || undefined,
      });
      setShowcase({
        ...showcase,
        annotations: [...showcase.annotations, ann],
      });
      setAnnotationLabel('');
      setAnnotationMarkdown('');
    } catch (err) {
      alert((err as Error).message || 'Failed to add annotation');
    } finally {
      setAddingAnnotation(false);
    }
  };

  // ── Delete annotation (owner) ───────────────────────────────
  const handleDeleteAnnotation = async (annotationId: string) => {
    if (!showcase) return;
    try {
      await apiDelete(`/showcases/${slug}/annotations/${annotationId}`);
      setShowcase({
        ...showcase,
        annotations: showcase.annotations.filter((a) => a.id !== annotationId),
      });
    } catch (err) {
      alert((err as Error).message || 'Failed to delete annotation');
    }
  };

  // ── Publish / unpublish (owner, edit mode) ──────────────────
  const handleTogglePublish = async () => {
    if (!showcase) return;
    try {
      await apiPatch(`/showcases/${slug}`, { is_published: !showcase.is_published });
      setShowcase({ ...showcase, is_published: !showcase.is_published });
    } catch (err) {
      alert((err as Error).message || 'Failed to update showcase');
    }
  };

  // ── Share button ────────────────────────────────────────────
  const handleShare = () => {
    navigator.clipboard.writeText(window.location.origin + `/showcase/${slug}`);
    alert('Link copied to clipboard!');
  };

  // ── Loading ─────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8 space-y-4">
        <div className="skeleton h-8 w-2/3" />
        <div className="skeleton h-64" />
        <div className="skeleton h-12" />
      </div>
    );
  }

  // ── Not found / unpublished (public) ────────────────────────
  if (error || !showcase) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="mb-4 text-4xl">📼</div>
        <h2 className="mb-1 text-lg font-semibold text-white">Showcase not found</h2>
        <p className="mb-6 text-sm text-surface-500">
          This showcase doesn't exist or isn't published yet.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 transition-all active:scale-[0.97]"
        >
          Back to Home
        </Link>
      </div>
    );
  }

  const language = 'plaintext'; // Recorded language not persisted in showcase; fallback

  return (
    <div className="flex h-full flex-col">
      {/* ── Header ── */}
      <div className="flex h-12 items-center justify-between border-b border-surface-800/60 bg-surface-950/90 px-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/" className="text-xs text-surface-500 hover:text-white transition-colors">←</Link>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-white truncate">{showcase.title}</h1>
            {showcase.description && (
              <p className="text-[11px] text-surface-500 truncate">{showcase.description}</p>
            )}
          </div>
          {!showcase.is_published && isEditMode && (
            <span className="px-2 py-0.5 text-[10px] font-medium rounded-full bg-warning/10 text-warning">
              Preview — unpublished
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isEditMode && isOwner && (
            <button
              onClick={handleTogglePublish}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                showcase.is_published
                  ? 'bg-surface-800/80 text-surface-300 hover:bg-surface-700/80'
                  : 'bg-success text-white hover:bg-success/90'
              }`}
            >
              {showcase.is_published ? 'Unpublish' : 'Publish'}
            </button>
          )}
          <button
            onClick={handleShare}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-surface-800/80 text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
          >
            🔗 Share
          </button>
        </div>
      </div>

      {/* ── Body: Monaco (replay) + Annotations sidebar ── */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 min-w-0 relative">
          <MonacoEditor
            yDoc={playbackDoc}
            provider={null}
            language={language}
            readOnly
            filename="replay"
          />
          {/* Empty state when no replay loaded */}
          {!playbackDoc && (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-950/80">
              <p className="text-sm text-surface-500">
                Use the timeline to scrub through the recording
              </p>
            </div>
          )}
        </div>

        {/* Annotations sidebar */}
        <div className="w-72 border-l border-surface-800/60 bg-surface-950 flex flex-col">
          <AnnotationsSidebar
            annotations={showcase.annotations ?? []}
            currentTimestamp={currentTime}
            isOwner={isOwner}
            onJumpTo={handleJumpTo}
            onDelete={isOwner ? handleDeleteAnnotation : undefined}
          />

          {/* Add annotation form (owner, edit mode) */}
          {isEditMode && isOwner && (
            <div className="border-t border-surface-800/60 p-3 space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-surface-500">
                Add step at {formatTime(currentTime)}
              </p>
              <input
                type="text"
                value={annotationLabel}
                onChange={(e) => setAnnotationLabel(e.target.value)}
                placeholder="Step label (e.g., 'Setup imports')"
                className="w-full rounded-lg bg-surface-800/60 border border-surface-700/60 px-2.5 py-1.5 text-xs text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
              />
              <input
                type="text"
                value={annotationMarkdown}
                onChange={(e) => setAnnotationMarkdown(e.target.value)}
                placeholder="Optional note"
                className="w-full rounded-lg bg-surface-800/60 border border-surface-700/60 px-2.5 py-1.5 text-xs text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
              />
              <button
                onClick={handleAddAnnotation}
                disabled={addingAnnotation || !annotationLabel.trim()}
                className="w-full rounded-lg bg-brand-600 py-1.5 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
              >
                {addingAnnotation ? 'Adding...' : 'Add Annotation'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Bottom: Timeline controls ── */}
      <div className="flex h-14 items-center gap-4 border-t border-surface-800/60 bg-surface-950 px-4">
        <button
          onClick={() => setIsPlaying(!isPlaying)}
          className="p-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-white transition"
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? '⏸' : '▶'}
        </button>

        <input
          type="range"
          min="0"
          max={Math.max(duration, 1)}
          value={currentTime}
          onChange={(e) => handleScrub(parseInt(e.target.value))}
          className="flex-1 h-2 appearance-none bg-surface-700 rounded-full accent-brand-500"
        />

        <span className="text-xs text-surface-400 font-mono w-28 text-right tabular-nums">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <select
          value={playbackSpeed}
          onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
          className="px-2 py-1 text-xs bg-surface-800 border border-surface-700 rounded text-surface-300"
        >
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={2}>2x</option>
          <option value={4}>4x</option>
        </select>
      </div>
    </div>
  );
}