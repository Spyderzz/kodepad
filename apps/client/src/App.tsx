import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { SignedIn, SignedOut, UserButton } from '@clerk/clerk-react';
import HomePage from './pages/HomePage.tsx';
import CreateRoomPage from './pages/CreateRoomPage.tsx';
import RoomPage from './pages/RoomPage.tsx';
import ProfilePage from './pages/ProfilePage.tsx';
import NotFoundPage from './pages/NotFoundPage.tsx';

function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      {/* Top Navigation Bar */}
      <header className="flex h-12 items-center justify-between border-b border-surface-800 bg-surface-900 px-4">
        <div className="flex items-center gap-3">
          <a href="/" className="text-lg font-bold text-brand-400 hover:text-brand-300 transition-colors">
            Kodepad
          </a>
        </div>

        <div className="flex items-center gap-3">
          <SignedIn>
            <UserButton
              appearance={{
                elements: {
                  userButtonAvatarBox: 'w-8 h-8',
                },
              }}
            />
          </SignedIn>
          <SignedOut>
            <a
              href="/sign-in"
              className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-500 transition-colors"
            >
              Sign In
            </a>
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
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}
