import { SignIn } from '@clerk/clerk-react';

export default function SignInPage() {
  return (
    <div className="flex h-full items-center justify-center bg-surface-950 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-brand-500/10 border border-brand-500/20">
            <svg className="h-5 w-5 text-brand-400" viewBox="0 0 20 20" fill="none">
              <rect x="2" y="2" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.6" />
              <rect x="11" y="2" width="7" height="7" rx="1.5" fill="currentColor" />
              <rect x="2" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.8" />
              <rect x="11" y="11" width="7" height="7" rx="1.5" fill="currentColor" opacity="0.4" />
            </svg>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white">Welcome back</h1>
          <p className="mt-1 text-xs text-surface-400">
            Sign in to Kodepad to continue coding together
          </p>
        </div>

        <SignIn
          path="/sign-in"
          routing="path"
          signUpUrl="/sign-up"
          afterSignInUrl="/"
          appearance={{
            layout: {
              unsafe_disableDevelopmentModeWarnings: true,
            },
            variables: {
              colorBackground: '#171717',
              colorInputBackground: '#262626',
              colorInputText: '#ffffff',
              colorText: '#ffffff',
              colorTextSecondary: '#a3a3a3',
              colorPrimary: '#3b82f6',
              colorDanger: '#ef4444',
              colorNeutral: '#ffffff',
              borderRadius: '0.5rem',
            },
            elements: {
              rootBox: 'w-full',
              cardBox: 'shadow-none border-0 w-full',
              card: '!bg-surface-900 !border !border-surface-800 !shadow-none !p-6 !rounded-lg w-full',
              headerTitle: 'hidden',
              headerSubtitle: 'hidden',
              header: 'hidden',
              socialButtonsBlockButton:
                '!rounded-lg !border !border-surface-700 !bg-surface-800 px-4 py-2.5 text-sm font-medium !text-white hover:!bg-surface-700 transition-colors',
              socialButtonsBlockButtonText: '!text-white font-medium text-xs',
              dividerLine: '!bg-surface-800',
              dividerText: '!text-surface-500 text-xs',
              formFieldLabel: '!text-surface-300 text-xs font-medium',
              formFieldInput:
                '!rounded-lg !border !border-surface-700 !bg-surface-800 px-3.5 py-2.5 text-sm !text-white placeholder:!text-surface-500 outline-none transition-colors focus:!border-brand-500',
              formButtonPrimary:
                '!rounded-lg !bg-white hover:!bg-surface-200 py-2.5 text-sm font-semibold !text-surface-950 transition-colors !shadow-none',
              footerActionLink: '!text-brand-400 hover:!text-brand-300 text-xs font-medium',
              footerActionText: '!text-surface-400 text-xs',
              footer: '!bg-transparent !border-t !border-surface-800/80 pt-3 mt-3',
              footerPages: 'hidden',
              footerPagesLink: 'hidden',
              identityPreviewEditButton: '!text-brand-400',
              formFieldError: '!text-red-400 text-xs',
              formFieldErrorText: '!text-red-400',
            },
          }}
        />

        <p className="mt-6 text-center text-xs text-surface-600">
          Kodepad • Real-time collaborative workspace
        </p>
      </div>
    </div>
  );
}
