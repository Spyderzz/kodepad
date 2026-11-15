import { useState } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { SignedIn, SignedOut, UserButton, useAuth } from '@clerk/clerk-react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import HomePage from './pages/HomePage.tsx';
import CreateRoomPage from './pages/CreateRoomPage.tsx';
import RoomPage from './pages/RoomPage.tsx';
import ProfileSettingsPage from './pages/ProfileSettingsPage.tsx';
import PublicProfilePage from './pages/PublicProfilePage.tsx';
import SignInPage from './pages/SignInPage.tsx';
import SignUpPage from './pages/SignUpPage.tsx';
import InvitePage from './pages/InvitePage.tsx';
import ShowcasePage from './pages/ShowcasePage.tsx';
import ChallengeInterviewerView from './pages/ChallengeInterviewerView.tsx';
import ChallengeCandidateView from './pages/ChallengeCandidateView.tsx';
import McpShowcasePage from './pages/McpShowcasePage.tsx';
import CommunityPage from './pages/CommunityPage.tsx';
import NotFoundPage from './pages/NotFoundPage.tsx';
import { GitHubImportModal } from './components/room/GitHubImportModal.tsx';

function NavBar({ onOpenImportModal }: { onOpenImportModal: () => void }) {
  const { isSignedIn, isLoaded } = useAuth();
  const location = useLocation();
  const isInRoom = location.pathname.startsWith('/room/');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Active state helpers
  const isRoomsActive = location.pathname === '/' || location.pathname === '/create';
  const isCommunityActive = location.pathname.startsWith('/community');
  const isMcpActive = location.pathname.startsWith('/mcp');

  return (
    <header className="flex h-14 items-center justify-between border-b border-surface-800 bg-surface-950 px-4 sm:px-6">
      {/* Left: Brand + Nav Links */}
      <div className="flex items-center gap-6">
        {/* Brand Wordmark */}
        <Link
          to="/"
          className="flex items-center gap-2 text-base font-semibold text-white hover:text-brand-400 transition-colors"
        >
          {/* Logo mark */}
          <svg className="h-5 w-5 text-brand-500" viewBox="0 0 20 20" fill="none">
            <rect x="2" y="2" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.6" />
            <rect x="11" y="2" width="7" height="7" rx="1.5" fill="currentColor" />
            <rect x="2" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.8" />
            <rect x="11" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.4" />
          </svg>
          <span className="tracking-tight font-bold">kodepad</span>
        </Link>

        {/* Global Navigation Bar */}
        {!isInRoom && (
          <nav className="hidden md:flex items-center gap-1">
            <Link
              to="/"
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                isRoomsActive
                  ? 'bg-surface-800 text-white font-semibold'
                  : 'text-surface-400 hover:text-surface-200 hover:bg-surface-900'
              }`}
            >
              Rooms
            </Link>

            <button
              onClick={onOpenImportModal}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-surface-400 hover:text-surface-200 hover:bg-surface-900 transition-colors flex items-center gap-1.5"
            >
              <span>Editor</span>
              <span className="rounded bg-surface-800 px-1 py-0.2 text-[10px] text-surface-400 font-mono">Sandbox</span>
            </button>

            <Link
              to="/community"
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                isCommunityActive
                  ? 'bg-surface-800 text-white font-semibold'
                  : 'text-surface-400 hover:text-surface-200 hover:bg-surface-900'
              }`}
            >
              Communities
            </Link>

            <Link
              to="/mcp"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                isMcpActive
                  ? 'bg-surface-800 text-white font-semibold'
                  : 'text-surface-400 hover:text-surface-200 hover:bg-surface-900'
              }`}
            >
              <span>MCP Protocol</span>
              <span className="flex items-center gap-1 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-blue-400 border border-blue-500/30">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-400 animate-pulse" />
                Live
              </span>
            </Link>
          </nav>
        )}
      </div>

      {/* Right: Actions & User Info */}
      <div className="flex items-center gap-2.5">
        {!isInRoom && (
          <>
            {/* Connect GitHub Repo Button */}
            <button
              onClick={onOpenImportModal}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-surface-700 bg-surface-900 hover:bg-surface-800 px-3 py-1.5 text-xs font-medium text-surface-200 transition-colors"
            >
              <svg className="h-3.5 w-3.5 text-surface-400" viewBox="0 0 16 16" fill="currentColor">
                <path fillRule="evenodd" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
              </svg>
              <span>Import Repo</span>
            </button>

            {/* Create Room Button */}
            {isLoaded && isSignedIn && (
              <Link
                to="/create"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-medium text-white transition-colors shadow-sm"
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
                  <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <span>New Room</span>
              </Link>
            )}
          </>
        )}

        <SignedIn>
          <div className="flex items-center gap-3">
            <Link
              to="/settings/profile"
              className="text-xs text-surface-400 hover:text-white transition-colors"
            >
              Settings
            </Link>
            <UserButton
              appearance={{
                elements: {
                  userButtonAvatarBox: 'w-7 h-7',
                  userButtonOuterIdentifier: 'text-surface-300 text-sm',
                  userButtonPopoverCard: 'bg-surface-900 border border-surface-800 shadow-xl',
                  userButtonPopoverText: 'text-surface-200',
                  userButtonPopoverActionButton: 'text-surface-300 hover:bg-surface-800',
                },
              }}
            />
          </div>
        </SignedIn>

        <SignedOut>
          <div className="flex items-center gap-2">
            <Link
              to="/sign-in"
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-surface-400 hover:text-white transition-colors"
            >
              Sign In
            </Link>
            <Link
              to="/sign-up"
              className="rounded-lg bg-white hover:bg-surface-100 px-3 py-1.5 text-xs font-medium text-surface-950 transition-colors font-semibold"
            >
              Sign Up
            </Link>
          </div>
        </SignedOut>

        {/* Mobile menu trigger */}
        {!isInRoom && (
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden rounded-lg p-1.5 text-surface-400 hover:bg-surface-800 hover:text-white"
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M3 5h14a1 1 0 010 2H3a1 1 0 010-2zm0 4h14a1 1 0 010 2H3a1 1 0 010-2zm0 4h14a1 1 0 010 2H3a1 1 0 010-2z" />
            </svg>
          </button>
        )}
      </div>

      {/* Mobile Dropdown Drawer */}
      {mobileMenuOpen && !isInRoom && (
        <div className="absolute top-14 left-0 right-0 z-40 border-b border-surface-800 bg-surface-950 p-4 md:hidden space-y-2">
          <Link
            to="/"
            onClick={() => setMobileMenuOpen(false)}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-surface-300 hover:bg-surface-900"
          >
            Explore Rooms
          </Link>
          <button
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenImportModal();
            }}
            className="w-full text-left rounded-lg px-3 py-2 text-sm font-medium text-surface-300 hover:bg-surface-900"
          >
            Editor & GitHub Sandbox
          </button>
          <Link
            to="/community"
            onClick={() => setMobileMenuOpen(false)}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-surface-300 hover:bg-surface-900"
          >
            Colleges & Communities
          </Link>
          <Link
            to="/mcp"
            onClick={() => setMobileMenuOpen(false)}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-blue-400 hover:bg-surface-900"
          >
            Model Context Protocol (MCP) Showcase
          </Link>
        </div>
      )}
    </header>
  );
}

function AppShell({ children }: { children: React.ReactNode }) {
  const [importModalOpen, setImportModalOpen] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <NavBar onOpenImportModal={() => setImportModalOpen(true)} />
      <main className="flex-1 overflow-hidden">
        {children}
      </main>
      <GitHubImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/create" element={<CreateRoomPage />} />
          <Route path="/room/:nanoid" element={<RoomPage />} />
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/mcp" element={<McpShowcasePage />} />
          <Route path="/join/:code" element={<InvitePage />} />
          <Route path="/showcase/:slug" element={<ShowcasePage />} />
          <Route path="/room/:nanoid/challenge/interviewer" element={<ChallengeInterviewerView />} />
          <Route path="/room/:nanoid/challenge/candidate" element={<ChallengeCandidateView />} />
          <Route path="/@:slug" element={<PublicProfilePage />} />
          <Route path="/settings/profile" element={<ProfileSettingsPage />} />
          <Route path="/sign-in" element={<SignInPage />} />
          <Route path="/sign-up" element={<SignUpPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppShell>
      <SpeedInsights />
    </BrowserRouter>
  );
}
