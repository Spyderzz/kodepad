import { useState, useEffect, useRef, memo } from 'react';
import { useRecording } from '../../hooks/useRecording';

interface RecordingTimelineProps {
  roomNanoid: string;
  onTimeChange?: (timestamp: number) => void;
}

function RecordingTimelineImpl({ roomNanoid, onTimeChange }: RecordingTimelineProps) {
  const {
    segments,
    meta,
    loading,
    playbackDoc: _playbackDoc,
    isPlaying,
    playbackSpeed,
    error,
    loadSegments,
    replayRange,
    setIsPlaying,
    setPlaybackSpeed,
    setPlaybackProgress,
  } = useRecording(roomNanoid);

  // The playback loop reads the callback through a ref. As a dependency it tore
  // the animation down and rebuilt it on every parent render, which for a parent
  // that re-renders while the user types meant a restart per keystroke.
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
    if (meta) setDuration(meta.duration_ms);
  }, [meta]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) return;

    const step = () => {
      setCurrentTime(prev => {
        const next = prev + (16 * playbackSpeed); // ~60fps * speed
        if (next >= duration) {
          setIsPlaying(false);
          return duration;
        }
        onTimeChangeRef.current?.(next);
        setPlaybackProgress(next / duration);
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
    const time = parseInt(e.target.value);
    setCurrentTime(time);
    onTimeChange?.(time);
    setPlaybackProgress(time / duration);

    // Replay for this time window (±30s)
    replayRange(Math.max(0, time - 30000), time + 30000).catch((err) => {
      // eslint-disable-next-line no-console
      console.error(err);
    });
  };

  if (loading) {
    return <div className="h-16 flex items-center justify-center text-xs text-surface-500">Loading recording...</div>;
  }

  if (error) {
    return (
      <div className="h-16 flex items-center justify-center text-xs text-error bg-error/5 rounded-lg px-4">
        Recording unavailable: {error}
      </div>
    );
  }

  if (!meta || meta.total_segments === 0) {
    return (
      <div className="h-16 flex items-center justify-center text-xs text-surface-500">
        No recording available yet
      </div>
    );
  }

  const recordingStartMs = meta.started_at ? new Date(meta.started_at).getTime() : 0;
  const progressRatio = duration > 0 ? currentTime / duration : 0;

  return (
    <div className="bg-surface-900/60 border border-surface-800 rounded-xl p-4">
      <div className="flex items-center gap-4 mb-4">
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
          max={duration}
          value={currentTime}
          onChange={handleScrub}
          className="flex-1 h-2 appearance-none bg-surface-700 rounded-full accent-brand-500"
        />

        <span className="text-xs text-surface-400 font-mono w-24 text-right tabular-nums">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <select
          value={playbackSpeed}
          onChange={e => setPlaybackSpeed(parseFloat(e.target.value))}
          className="px-2 py-1 text-xs bg-surface-800 border border-surface-700 rounded text-surface-300"
        >
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={2}>2x</option>
          <option value={4}>4x</option>
        </select>
      </div>

      {/* Segment markers */}
      <div className="relative h-3 bg-surface-800 rounded-full overflow-hidden">
        {segments.map(seg => {
          const startRatio = duration > 0
            ? (new Date(seg.start_timestamp).getTime() - recordingStartMs) / duration
            : 0;
          const endRatio = duration > 0
            ? (new Date(seg.end_timestamp).getTime() - recordingStartMs) / duration
            : 0;
          const clampedStartRatio = Math.max(0, Math.min(1, startRatio));
          const clampedEndRatio = Math.max(0, Math.min(1, endRatio));
          const widthRatio = Math.max(0, clampedEndRatio - clampedStartRatio);
          return (
            <div
              key={seg.segment_index}
              className="absolute top-0 bottom-0 bg-brand-500/40 border-x border-brand-500/60"
              style={{
                left: `${clampedStartRatio * 100}%`,
                width: `${widthRatio * 100}%`,
              }}
              title={`Segment ${seg.segment_index}: ${seg.update_count} updates`}
            />
          );
        })}
        {/* Progress bar */}
        <div
          className="absolute top-0 bottom-0 bg-brand-400/60 pointer-events-none"
          style={{ width: `${progressRatio * 100}%` }}
        />
      </div>
    </div>
  );
}

function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? h + ':' : ''}${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Memoised: the timeline owns a request-animation-frame loop and a segment fetch,
 * neither of which should be disturbed because an unrelated part of the page
 * re-rendered.
 */
export const RecordingTimeline = memo(RecordingTimelineImpl);
