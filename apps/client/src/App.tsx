import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { SignedIn, SignedOut, UserButton, useAuth } from '@clerk/clerk-react';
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
import NotFoundPage from './pages/NotFoundPage.tsx';

function NavBar() {
  const { isSignedIn, isLoaded } = useAuth();
  const location = useLocation();
  const isInRoom = location.pathname.startsWith('/room/');

  return (
    <header className="flex h-12 items-center justify-between border-b border-surface-800/80 bg-surface-950/90 backdrop-blur-sm px-4">
      <div className="flex items-center gap-4">
        {/* Brand Wordmark */}
        <Link
          to="/"
          className="flex items-center gap-2 text-lg font-semibold text-white hover:text-brand-400 transition-colors"
        >
          {/* Small logo mark */}
          <svg className="h-5 w-5 text-brand-500" viewBox="0 0 20 20" fill="none">
            <rect x="2" y="2" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.6" />
            <rect x="11" y="2" width="7" height="7" rx="1.5" fill="currentColor" />
            <rect x="2" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.8" />
            <rect x="11" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.4" />
          </svg>
          <span className="tracking-tight">kodepad</span>
        </Link>

        {/* Contextual nav — only show when not in a room */}
        {!isInRoom && isLoaded && isSignedIn && (
          <Link
            to="/create"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600/90 hover:bg-brand-600 px-3 py-1.5 text-xs font-medium text-white transition-all active:scale-95"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            New Room
          </Link>
        )}
      </div>

      <div className="flex items-center gap-2">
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
          <Link
            to="/sign-in"
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-surface-300 hover:text-white hover:bg-surface-800/60 transition-colors"
          >
            Sign In
          </Link>
          <Link
            to="/sign-up"
            className="rounded-lg bg-brand-600/90 hover:bg-brand-600 px-3 py-1.5 text-xs font-medium text-white transition-all active:scale-95"
          >
            Sign Up
          </Link>
        </SignedOut>
      </div>
    </header>
  );
}

function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <NavBar />
      <main className="flex-1 overflow-hidden">
        {children}
      </main>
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
    </BrowserRouter>
  );
}
