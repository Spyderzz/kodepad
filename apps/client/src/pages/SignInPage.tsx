import { SignIn } from '@clerk/clerk-react';

export default function SignInPage() {

  return (
    <div className="flex h-full items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-bold text-white">Welcome back</h1>
          <p className="mt-1 text-sm text-surface-400">
            Sign in to Kodepad to continue coding together
          </p>
        </div>

        <SignIn
          path="/sign-in"
          routing="path"
          signUpUrl="/sign-up"
          afterSignInUrl="/"
          appearance={{
            baseTheme: undefined,
            elements: {
              rootBox: 'w-full',
              card: 'bg-surface-900 border border-surface-800 shadow-lg shadow-black/20',
              headerTitle: 'text-white text-lg',
              headerSubtitle: 'text-surface-400',
              socialButtonsBlockButton:
                'border border-surface-700 bg-surface-800 text-white hover:bg-surface-700 hover:border-surface-600',
              socialButtonsBlockButtonText: 'text-white font-medium',
              dividerLine: 'bg-surface-700',
              dividerText: 'text-surface-500',
              formFieldLabel: 'text-surface-300',
              formFieldInput:
                'bg-surface-800 border-surface-700 text-white placeholder:text-surface-500 focus:border-brand-500',
              formButtonPrimary:
                'bg-brand-600 hover:bg-brand-500 text-white',
              footerActionLink: 'text-brand-400 hover:text-brand-300',
              footerActionText: 'text-surface-400',
              identityPreviewEditButton: 'text-brand-400',
              formFieldError: 'text-red-400',
            },
          }}
        />

        <p className="mt-4 text-center text-xs text-surface-600">
          By signing in, you agree to our Terms of Service and Privacy Policy.
        </p>
      </div>
    </div>
  );
}
