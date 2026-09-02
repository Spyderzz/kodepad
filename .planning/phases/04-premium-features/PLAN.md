# Phase 4 Plan: Premium Features, WebContainers & Billing

## Phase Goal
Deliver the premium commercial and in-browser execution layer for Kodepad:
1. In-browser full Node.js execution via WebContainers (`@webcontainer/api`) with interactive xterm terminal and live dev server preview.
2. Stripe billing system with checkout, customer portal, webhook lifecycle, 3-day grace period, and subscription tier persistence.
3. Pro tier gating, tier matrix, rate limit differentiation, and encrypted GitHub private repository import.
4. Advanced Pro AI capabilities (Gemini 1.5 Pro code generation from comments, OWASP security scanning, automated fix patches).

## Plans

- **Plan 4.1: WebContainers In-Browser Execution & Terminal UI**
  - Cross-Origin Isolation headers (`COOP: same-origin`, `COEP: require-corp` / `credentialless`)
  - WebContainers singleton lifecycle & Yjs VFS sync
  - xterm.js terminal integration (`npm install`, `npm run dev`, interactive shell)
  - Embedded preview pane with `server-ready` port detection
  - Browser compatibility detection with automatic Judge0 CE fallback

- **Plan 4.2: Stripe Billing System & Subscription Lifecycle**
  - Database schema (`015_subscriptions.sql` & `users.tier`)
  - Stripe SDK integration, Checkout sessions & Customer Portal routes
  - Webhook processing (`checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`)
  - 3-day grace period logic & tier downgrade lifecycle
  - Pricing page (`/pricing`) and billing settings UI

- **Plan 4.3: Pro Tier Gating & Private GitHub Repo Import**
  - Encrypted GitHub token storage (`016_github_tokens.sql`)
  - Private repo import endpoint with Octokit and branch selection
  - Tier middleware (`requireTier('pro')`) with Redis cache
  - Differentiated rate limiting (Free vs Pro)
  - `<ProFeatureGate>` and upgrade modal UI components

- **Plan 4.4: Pro AI Suite & Security Scanning Engine**
  - Gemini 1.5 Pro integration for advanced reasoning
  - Code generation from inline comments (`/api/v1/ai/generate-from-comment`)
  - In-browser and server-side OWASP security vulnerability scanner (`/api/v1/ai/security-scan`)
  - Security audit panel with one-click patch application to room VFS

## Verification Strategy
- Server unit/integration tests for billing, webhooks, private GitHub import, and security scanning
- Client unit tests for WebContainers hook, terminal component, and Pro gating
- Monorepo typecheck and build validation
