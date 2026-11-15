import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 bg-surface-950 px-4">
      <div className="text-center">
        {/* Code-ish 404 */}
        <div className="mb-4 font-mono text-7xl font-bold tracking-tight text-surface-800">
          <span>4</span>
          <span>0</span>
          <span>4</span>
        </div>

        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-surface-900 border border-surface-800 px-3.5 py-1">
          <span className="text-[10px] font-medium text-surface-500 font-mono">Error: Not Found</span>
        </div>

        <p className="mt-3 text-sm text-surface-500">
          This page doesn't exist — maybe it was never written.
        </p>

        <div className="mt-8 flex items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 transition-all"
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
              <path d="M10 4l-4 4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
