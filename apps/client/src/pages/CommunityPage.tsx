import { useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { Link } from 'react-router-dom';
import { CollegeVerification } from '../components/room/CollegeVerification';
import { CollegeLeaderboard } from '../components/room/CollegeLeaderboard';
import { CollegeEvents } from '../components/room/CollegeEvents';

interface VerifiedCollege {
  id: string;
  name: string;
  domain: string;
}

const SAMPLE_COMMUNITIES = [
  {
    name: 'UC Berkeley Coding Club',
    domain: 'berkeley.edu',
    members: 342,
    activeRooms: 8,
    ranking: '#1 in CS 61A Hackathon',
    badge: 'Verified University',
  },
  {
    name: 'MIT Algorithmic Society',
    domain: 'mit.edu',
    members: 512,
    activeRooms: 14,
    ranking: '#1 Inter-Collegiate Rank',
    badge: 'Verified University',
  },
  {
    name: 'Stanford Code & AI Lab',
    domain: 'stanford.edu',
    members: 429,
    activeRooms: 11,
    ranking: '#2 Inter-Collegiate Rank',
    badge: 'Verified University',
  },
  {
    name: 'Carnegie Mellon Systems Group',
    domain: 'cmu.edu',
    members: 288,
    activeRooms: 6,
    ranking: 'Top OS & Compiler Clan',
    badge: 'Verified University',
  },
  {
    name: 'IIT Bombay Developer Circle',
    domain: 'iitb.ac.in',
    members: 375,
    activeRooms: 9,
    ranking: 'Top Competitive Programming',
    badge: 'Verified University',
  },
];

const UPCOMING_HACKATHONS = [
  {
    title: 'Inter-College Algorithm Sprint 2026',
    organizer: 'National Collegiate League',
    date: 'Saturday, 18:00 UTC',
    participants: 128,
    prize: 'Academic Honor & $2,500 Cloud Credits',
    language: 'Polyglot (Python, C++, Rust)',
  },
  {
    title: 'Distributed Systems & CRDT Hack',
    organizer: 'Kodepad Engineering Hub',
    date: 'Next Week',
    participants: 84,
    prize: 'Fast-track Tech Interviews',
    language: 'TypeScript & Go',
  },
];

export default function CommunityPage() {
  const { isSignedIn } = useAuth();
  const [verifiedCollege, setVerifiedCollege] = useState<VerifiedCollege | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'leaderboard' | 'events' | 'verify'>('overview');

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-surface-950 text-surface-100">
      {/* ─── Hero Header ────────────────────────────────────────── */}
      <section className="border-b border-surface-800 bg-surface-950 px-6 py-10 sm:py-12">
        <div className="mx-auto max-w-6xl">
          <div className="mb-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-400">
              <span className="h-2 w-2 rounded-full bg-blue-400" />
              Verified Collegiate Network
            </span>
            <span className="rounded-full border border-surface-700 bg-surface-900 px-2.5 py-1 text-xs text-surface-400">
              48+ Universities Active
            </span>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Colleges & Developer Communities
          </h1>
          <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-surface-400 sm:text-base">
            Collaborate with peers from your university, compete in weekly inter-college coding sprints, and access exclusive private campus study rooms.
          </p>

          {/* Verification Status Banner */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-surface-800 bg-surface-900/60 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-surface-700 bg-surface-800 text-lg">
                🎓
              </div>
              <div>
                <div className="text-xs font-semibold text-white">
                  {verifiedCollege ? `Verified Student at ${verifiedCollege.name}` : 'Student Verification'}
                </div>
                <div className="text-[11px] text-surface-400">
                  {verifiedCollege
                    ? `Campus domain: @${verifiedCollege.domain} · All college rooms and leaderboards unlocked`
                    : 'Verify your institution email (.edu) to represent your university on the leaderboard'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!verifiedCollege ? (
                <button
                  onClick={() => setActiveTab('verify')}
                  className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
                >
                  Verify Student Email
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Verified
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ─── Navigation Tabs ────────────────────────────────────── */}
      <div className="mx-auto w-full max-w-6xl px-6 py-6">
        <div className="flex border-b border-surface-800 gap-6">
          <button
            onClick={() => setActiveTab('overview')}
            className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
              activeTab === 'overview'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-surface-400 hover:text-surface-200'
            }`}
          >
            Campus Hub Overview
          </button>
          <button
            onClick={() => setActiveTab('leaderboard')}
            className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
              activeTab === 'leaderboard'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-surface-400 hover:text-surface-200'
            }`}
          >
            Campus Leaderboard
          </button>
          <button
            onClick={() => setActiveTab('events')}
            className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
              activeTab === 'events'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-surface-400 hover:text-surface-200'
            }`}
          >
            Campus Events & Hackathons
          </button>
          <button
            onClick={() => setActiveTab('verify')}
            className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
              activeTab === 'verify'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-surface-400 hover:text-surface-200'
            }`}
          >
            Institutional Verification
          </button>
        </div>

        {/* ─── TAB 1: Overview ──────────────────────────────────── */}
        {activeTab === 'overview' && (
          <div className="mt-6 space-y-8">
            {/* Active College Communities */}
            <div>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">Active Collegiate Communities</h2>
                  <p className="text-xs text-surface-400">Verified university clubs coding synchronously on Kodepad</p>
                </div>
                <Link
                  to="/create"
                  className="rounded-lg border border-surface-700 bg-surface-900 px-3 py-1.5 text-xs font-medium text-surface-300 hover:bg-surface-800 hover:text-white transition-colors"
                >
                  Create College Room +
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {SAMPLE_COMMUNITIES.map((c) => (
                  <div
                    key={c.domain}
                    className="flex flex-col justify-between rounded-xl border border-surface-800 bg-surface-900/50 p-4 transition-all hover:border-surface-700"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-blue-400">@{c.domain}</span>
                        <span className="rounded bg-surface-800 px-1.5 py-0.5 text-[10px] text-surface-400 font-medium">
                          {c.badge}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold text-white">{c.name}</h3>
                      <div className="mt-2 text-xs text-emerald-400 font-medium">
                        🏆 {c.ranking}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-surface-800/80 pt-3 text-xs text-surface-400">
                      <span>{c.members} Members</span>
                      <span className="flex items-center gap-1.5 text-surface-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {c.activeRooms} Live Rooms
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Upcoming Hackathons */}
            <div>
              <h2 className="mb-1 text-base font-semibold text-white">Collegiate Hackathons & Sprints</h2>
              <p className="mb-4 text-xs text-surface-400">Timed collaborative challenges with real-time spectator replay</p>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {UPCOMING_HACKATHONS.map((hack) => (
                  <div
                    key={hack.title}
                    className="rounded-xl border border-surface-800 bg-surface-900/60 p-5 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs text-surface-400">
                        <span>{hack.organizer}</span>
                        <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 font-medium text-blue-400">
                          {hack.date}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold text-white">{hack.title}</h3>
                      <div className="mt-2 text-xs text-surface-400">
                        Prize: <strong className="text-surface-200">{hack.prize}</strong>
                      </div>
                      <div className="mt-1 text-xs text-surface-500">
                        Environments: {hack.language}
                      </div>
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-surface-800 pt-3">
                      <span className="text-xs text-surface-400">{hack.participants} Registered</span>
                      <button
                        onClick={() => setActiveTab('events')}
                        className="rounded-lg bg-surface-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-surface-700 transition-colors"
                      >
                        View Details & Register →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB 2: Leaderboard ───────────────────────────────── */}
        {activeTab === 'leaderboard' && (
          <div className="mt-6">
            {verifiedCollege ? (
              <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">
                    {verifiedCollege.name} — Weekly Student Leaderboard
                  </h2>
                </div>
                <CollegeLeaderboard collegeId={verifiedCollege.id} />
              </div>
            ) : (
              <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-8 text-center max-w-2xl mx-auto">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-500/10 text-2xl mb-4">
                  🏆
                </div>
                <h3 className="text-lg font-semibold text-white">Inter-College Leaderboards</h3>
                <p className="mt-2 text-xs leading-relaxed text-surface-400">
                  Verify your university student email address to unlock your college’s private leaderboard, track weekly points earned in live coding rooms, and rank among your peers.
                </p>
                <div className="mt-6 flex justify-center">
                  <button
                    onClick={() => setActiveTab('verify')}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
                  >
                    Verify College Email Now
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 3: Events ────────────────────────────────────── */}
        {activeTab === 'events' && (
          <div className="mt-6">
            {verifiedCollege ? (
              <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-6">
                <CollegeEvents collegeId={verifiedCollege.id} />
              </div>
            ) : (
              <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-8 text-center max-w-2xl mx-auto">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-500/10 text-2xl mb-4">
                  ⚡
                </div>
                <h3 className="text-lg font-semibold text-white">College Events & Coding Contests</h3>
                <p className="mt-2 text-xs leading-relaxed text-surface-400">
                  Participate in internal university hackathons, timed algorithm battles, and study jams. Requires a verified campus email domain.
                </p>
                <div className="mt-6 flex justify-center">
                  <button
                    onClick={() => setActiveTab('verify')}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
                  >
                    Verify College Email
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─── TAB 4: Verification ──────────────────────────────── */}
        {activeTab === 'verify' && (
          <div className="mt-6 max-w-xl mx-auto">
            <div className="rounded-xl border border-surface-800 bg-surface-900/80 p-6">
              <h2 className="mb-2 text-base font-semibold text-white">Verify Student Affiliation</h2>
              <p className="mb-6 text-xs text-surface-400 leading-relaxed">
                Enter your university-issued email address (ending in .edu, .ac.in, or registered institution domain). A 6-digit confirmation code will be sent to confirm your affiliation.
              </p>

              {isSignedIn ? (
                <CollegeVerification
                  onStatusChange={(s) => {
                    if (s?.isVerified && s.college) {
                      setVerifiedCollege({
                        id: s.college.id,
                        name: s.college.name,
                        domain: s.college.domain,
                      });
                    }
                  }}
                />
              ) : (
                <div className="rounded-lg border border-surface-800 bg-surface-950 p-6 text-center">
                  <p className="text-xs text-surface-400 mb-4">You must sign in before verifying your college email.</p>
                  <Link
                    to="/sign-in"
                    className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
                  >
                    Sign In to Continue
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
