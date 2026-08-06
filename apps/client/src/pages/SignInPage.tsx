import { SignIn } from '@clerk/clerk-react';

export default function SignInPage() {
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden px-4">
      {/* Background atmosphere */}
      <div className="absolute -top-32 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-brand-500/5 blur-[150px]" />
      <div className="absolute -bottom-32 right-1/4 h-64 w-64 rounded-full bg-accent-500/5 blur-[120px]" />

      <div className="relative w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/10">
            <svg className="h-6 w-6 text-brand-400" viewBox="0 0 20 20" fill="none">
              <rect x="2" y="2" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.6" />
              <rect x="11" y="2" width="7" height="7" rx="1.5" fill="currentColor" />
              <rect x="2" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.8" />
              <rect x="11" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.4" />
            </svg>
          </div>
          <h1 className="text-balance text-2xl font-bold tracking-tight text-white">Welcome back</h1>
          <p className="mt-1.5 text-sm text-surface-500">
            Sign in to Kodepad to continue coding together
          </p>
        </div>

        <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 backdrop-blur-sm p-6 shadow-xl shadow-black/20">
          <SignIn
            path="/sign-in"
            routing="path"
            signUpUrl="/sign-up"
            afterSignInUrl="/"
            appearance={{
              elements: {
                rootBox: 'w-full',
                card: 'bg-transparent shadow-none p-0',
                headerTitle: 'hidden',
                headerSubtitle: 'hidden',
                header: 'hidden',
                socialButtonsBlockButton:
                  'w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-4 py-2.5 text-sm font-medium text-white hover:bg-surface-700/60 hover:border-surface-600/60 transition-all',
                socialButtonsBlockButtonText: 'text-white font-medium',
                dividerLine: 'bg-surface-700/60',
                dividerText: 'text-surface-500 text-xs',
                formFieldLabel: 'text-surface-300 text-sm',
                formFieldInput:
                  'w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2.5 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50',
                formButtonPrimary:
                  'w-full rounded-xl bg-brand-600 hover:bg-brand-500 py-2.5 text-sm font-semibold text-white transition-all active:scale-[0.98]',
                footerActionLink: 'text-brand-400 hover:text-brand-300 text-sm',
                footerActionText: 'text-surface-500 text-sm',
                identityPreviewEditButton: 'text-brand-400',
                formFieldError: 'text-error text-sm',
                formFieldErrorText: 'text-error',
              },
            }}
          />
        </div>

        <p className="mt-5 text-center text-xs text-surface-600">
          By signing in, you agree to our Terms of Service and Privacy Policy.
        </p>
      </div>
    </div>
  );
}
