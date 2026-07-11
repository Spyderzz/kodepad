import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { SignedIn, SignedOut, UserButton } from '@clerk/clerk-react';
import HomePage from './pages/HomePage.tsx';
import CreateRoomPage from './pages/CreateRoomPage.tsx';
import RoomPage from './pages/RoomPage.tsx';
import ProfilePage from './pages/ProfilePage.tsx';
import SignInPage from './pages/SignInPage.tsx';
import SignUpPage from './pages/SignUpPage.tsx';
import InvitePage from './pages/InvitePage.tsx';
import NotFoundPage from './pages/NotFoundPage.tsx';

function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      {/* Top Navigation Bar */}
      <header className="flex h-12 items-center justify-between border-b border-surface-800 bg-surface-900 px-4">
        <div className="flex items-center gap-4">
          <Link
            to="/"
            className="text-lg font-bold text-brand-400 hover:text-brand-300 transition-colors"
          >
            Kodepad
          </Link>

          <SignedIn>
            <Link
              to="/create"
              className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-500 transition-colors"
            >
              + New Room
            </Link>
          </SignedIn>
        </div>

        <div className="flex items-center gap-3">
          <SignedIn>
            <div className="flex items-center gap-2">
              <Link
                to="/profile"
                className="text-xs text-surface-400 hover:text-white transition-colors"
              >
                Profile
              </Link>
              <UserButton
                appearance={{
                  elements: {
                    userButtonAvatarBox: 'w-7 h-7',
                    userButtonOuterIdentifier: 'text-surface-300 text-sm',
                  },
                }}
              />
            </div>
          </SignedIn>

          <SignedOut>
            <Link
              to="/sign-in"
              className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-500 transition-colors"
            >
              Sign In
            </Link>
            <Link
              to="/sign-up"
              className="rounded-md border border-surface-700 px-3 py-1.5 text-xs font-medium text-surface-300 hover:bg-surface-800 hover:text-white transition-colors"
            >
              Sign Up
            </Link>
          </SignedOut>
        </div>
      </header>

      {/* Main Content */}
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
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/sign-in" element={<SignInPage />} />
          <Route path="/sign-up" element={<SignUpPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}
