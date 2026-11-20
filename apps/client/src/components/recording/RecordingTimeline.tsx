import { useState, useEffect, useRef, memo } from 'react';
import { useRecording } from '../../hooks/useRecording';

interface RecordingTimelineProps {
  roomNanoid: string;
  onTimeChange?: (timestamp: number) => void;
  onClose?: () => void;
}

function RecordingTimelineImpl({ roomNanoid, onTimeChange, onClose }: RecordingTimelineProps) {
  const {
    segments,
    meta,
    loading,
    isPlaying,
    playbackSpeed,
    error,
    loadSegments,
    replayRange,
    setIsPlaying,
    setPlaybackSpeed,
    setPlaybackProgress,
  } = useRecording(roomNanoid);

  const onTimeChangeRef = useRef(onTimeChange);
  onTimeChangeRef.current = onTimeChange;

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(meta?.duration_ms ?? 0);
  const animationRef = useRef<number | undefined>(undefined);

  // Load segments on mount
  useEffect(() => {
    loadSegments();
  }, [loadSegments]);

  // Duration from meta
  useEffect(() => {
    if (meta && typeof meta.duration_ms === 'number' && !isNaN(meta.duration_ms)) {
      setDuration(meta.duration_ms);
    }
  }, [meta]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) return;

    const step = () => {
      setCurrentTime((prev) => {
        const next = prev + 16 * playbackSpeed;
        if (next >= duration) {
          setIsPlaying(false);
          return duration;
        }
        onTimeChangeRef.current?.(next);
        setPlaybackProgress(duration > 0 ? next / duration : 0);
        return next;
      });
      animationRef.current = requestAnimationFrame(step);
    };

    animationRef.current = requestAnimationFrame(step);
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [isPlaying, playbackSpeed, duration, setIsPlaying, setPlaybackProgress]);

  // Slider change → scrub to time window
  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseInt(e.target.value, 10);
    setCurrentTime(time);
    onTimeChange?.(time);
    if (duration > 0) {
      setPlaybackProgress(time / duration);
    }

    replayRange(Math.max(0, time - 30000), time + 30000).catch((err) => {
      // eslint-disable-next-line no-console
      console.error(err);
    });
  };

  if (loading) {
    return (
      <div className="flex h-10 items-center justify-between border-t border-surface-800/80 bg-surface-950/95 px-4 text-xs text-surface-500 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <div className="h-3 w-3 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          <span>Loading session recording...</span>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="text-surface-500 hover:text-white transition-colors" title="Close">
            ✕
          </button>
        )}
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-10 items-center justify-between border-t border-surface-800/80 bg-surface-950/95 px-4 text-xs text-error/80 backdrop-blur-md">
        <span>Session recording unavailable: {error}</span>
        {onClose && (
          <button type="button" onClick={onClose} className="text-surface-500 hover:text-white transition-colors" title="Close">
            ✕
          </button>
        )}
      </div>
    );
  }

  if (!meta || meta.total_segments === 0) {
    return (
      <div className="flex h-10 items-center justify-between border-t border-surface-800/80 bg-surface-950/95 px-4 text-xs text-surface-500 backdrop-blur-md">
        <span>No recording updates logged for this session yet.</span>
        {onClose && (
          <button type="button" onClick={onClose} className="text-surface-500 hover:text-white transition-colors" title="Close">
            ✕
          </button>
        )}
      </div>
    );
  }

  const recordingStartMs = meta.started_at ? new Date(meta.started_at).getTime() : 0;
  const safeDuration = !duration || isNaN(duration) || duration <= 0 ? 1 : duration;
  const progressRatio = Math.min(1, Math.max(0, currentTime / safeDuration));

  return (
    <div className="border-t border-surface-800/80 bg-surface-950/95 px-4 py-2 backdrop-blur-md select-none">
      <div className="flex items-center gap-3">
        {/* Play/Pause Button */}
        <button
          type="button"
          onClick={() => setIsPlaying(!isPlaying)}
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 hover:bg-brand-500 text-white shadow-xs transition active:scale-95"
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <svg className="h-3 w-3 fill-current" viewBox="0 0 16 16">
              <rect x="3" y="2" width="3.5" height="12" rx="1" />
              <rect x="9.5" y="2" width="3.5" height="12" rx="1" />
            </svg>
          ) : (
            <svg className="h-3 w-3 fill-current ml-0.5" viewBox="0 0 16 16">
              <path d="M4 2.5v11l9-5.5-9-5.5z" />
            </svg>
          )}
        </button>

        {/* Range Slider Scrubber */}
        <div className="relative flex flex-1 items-center">
          <input
            type="range"
            min="0"
            max={safeDuration}
            value={currentTime}
            onChange={handleScrub}
            className="w-full h-1.5 appearance-none bg-surface-800 rounded-full cursor-pointer accent-brand-500 focus:outline-none"
          />
        </div>

        {/* Timestamp */}
        <span className="text-[11px] text-surface-400 font-mono tabular-nums shrink-0">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        {/* Playback speed selector */}
        <select
          value={playbackSpeed}
          onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
          className="rounded-md border border-surface-800 bg-surface-900 px-2 py-0.5 text-[11px] font-medium text-surface-300 focus:outline-none focus:border-brand-500"
        >
          <option value={0.5}>0.5x</option>
          <option value={1}>1.0x</option>
          <option value={2}>2.0x</option>
          <option value={4}>4.0x</option>
        </select>

        {/* Close Timeline Button */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-surface-500 hover:bg-surface-800 hover:text-white transition-colors"
            title="Hide recording timeline"
          >
            ✕
          </button>
        )}
      </div>

      {/* Segment Markers Track */}
      {segments.length > 0 && (
        <div className="relative mt-1.5 h-1.5 w-full bg-surface-900 rounded-full overflow-hidden">
          {segments.map((seg) => {
            const startRatio = safeDuration > 0
              ? (new Date(seg.start_timestamp).getTime() - recordingStartMs) / safeDuration
              : 0;
            const endRatio = safeDuration > 0
              ? (new Date(seg.end_timestamp).getTime() - recordingStartMs) / safeDuration
              : 0;
            const clampedStartRatio = Math.max(0, Math.min(1, startRatio));
            const clampedEndRatio = Math.max(0, Math.min(1, endRatio));
            const widthRatio = Math.max(0.01, clampedEndRatio - clampedStartRatio);
            return (
              <div
                key={seg.segment_index}
                className="absolute top-0 bottom-0 bg-brand-500/50 hover:bg-brand-400"
                style={{
                  left: `${clampedStartRatio * 100}%`,
                  width: `${widthRatio * 100}%`,
                }}
                title={`Segment ${seg.segment_index}: ${seg.update_count} edits`}
              />
            );
          })}
          {/* Progress bar */}
          <div
            className="absolute top-0 bottom-0 bg-brand-400/80 pointer-events-none"
            style={{ width: `${progressRatio * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}

function formatTime(ms: number): string {
  if (!ms || isNaN(ms) || ms < 0) return '00:00';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? h + ':' : ''}${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const RecordingTimeline = memo(RecordingTimelineImpl);
