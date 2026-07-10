# Phase 1: Core Collaboration & Execution — Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-07-08
**Phase:** 1-Core Collaboration & Execution
**Areas discussed:** Spectator Delay, Editor Layout, Anonymous Flow, Execution Output UX, Chat Message UX, AI Ghost Text, Room Creation Flow

---

## Spectator Delay — Round 1

| Option | Description | Selected |
|--------|-------------|----------|
| Server-side buffer (Recommended) | Per-room FIFO buffer with spectator cursor advancing at real-time speed minus delay | ✓ |
| Timestamp-based filtering | Each Yjs update gets server timestamp; client filters out updates newer than now-minus-delay | |

**User's choice:** Server-side buffer
**Notes:** Delays both document state AND awareness data consistently. No risk of leaking future state.

| Option | Description | Selected |
|--------|-------------|----------|
| Full state snapshot (Recommended) | Spectator receives YDoc snapshot on join, buffer catches up to now-minus-delay | ✓ |
| Replay from buffer | Buffer retains full update history; spectator replays all buffered updates | |

**User's choice:** Full state snapshot
**Notes:** Snapshot size is bounded by document size, not time. More efficient than replaying from buffer.

| Option | Description | Selected |
|--------|-------------|----------|
| Fixed badge near editor (Recommended) | Persistent badge like "Live +7s" in editor toolbar | |
| Animated countdown-style indicator | Visual bar/ring showing spectator lag vs live | ✓ |

**User's choice:** Animated countdown-style indicator
**Notes:** More visually engaging than a static badge.

| Option | Description | Selected |
|--------|-------------|----------|
| Room owner only (Recommended) | Delay set at creation, adjustable by owner in settings | ✓ |
| Owner and collaborators | Any collaborator can adjust | |

**User's choice:** Room owner only
**Notes:** Avoids conflicts over who controls the delay.

---

## Editor Layout

| Option | Description | Selected |
|--------|-------------|----------|
| VS Code-style (Recommended) | Editor main area, chat right sidebar, execution bottom panel, room info top bar | ✓ |
| Three-column layout | Left sidebar (room info), center (editor), right sidebar (chat) | |
| Tabbed panel layout | All panels except editor as tabs in bottom area | |

**User's choice:** VS Code-style
**Notes:** Familiar to developers, maximizes editor space.

| Option | Description | Selected |
|--------|-------------|----------|
| Single file view with filename | Just Monaco Editor with filename displayed in tab-like bar | |
| Language selector + filename (Recommended) | Dropdown for language mode plus filename display | ✓ |

**User's choice:** Language selector + filename
**Notes:** Gives users a sense of control over what they're editing even with a single file.

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-open on run, dismissible (Recommended) | Bottom panel slides up on run, user can close it | ✓ |
| Always visible | Output panel always docked at bottom | |
| Manual toggle only | Output panel opens only on toggle click | |

**User's choice:** Auto-open on run, dismissible
**Notes:** Minimizes clicks. Next run re-opens it automatically.

| Option | Description | Selected |
|--------|-------------|----------|
| Right sidebar panel (Recommended) | Resizable right sidebar for chat | ✓ |
| Bottom panel tab alongside execution | Chat shares bottom panel as tab alongside Output | |

**User's choice:** Right sidebar panel
**Notes:** Keeps chat visible while coding without switching tabs.

| Option | Description | Selected |
|--------|-------------|----------|
| Same layout, read-only editor (Recommended) | Spectator sees same arrangement but cannot edit | ✓ |
| Simplified spectator layout | Streamlined view without run button or execution panel | |

**User's choice:** Same layout, read-only editor
**Notes:** Consistent experience for both roles, easier to maintain one layout.

---

## Anonymous Flow

| Option | Description | Selected |
|--------|-------------|----------|
| Invite link only (Recommended) | Anonymous users enter via invite link, no discovery feed | |
| Read-only room directory | Anonymous can browse room names/descriptions | |
| Full discovery access | Anonymous can browse and enter any public room | |

**User's choice (Other):** Anonymous access gated by room type set at creation. Room types (public, private, college, challenge, showcase) determine what anonymous users can see.
**Notes:** Public rooms allow discovery + spectating. Private rooms require invite link. This ties anonymous access into the room type system rather than a separate anonymous flow.

| Option | Description | Selected |
|--------|-------------|----------|
| View delayed editor | See the delayed code stream | ✓ |
| View chat messages | Read the room chat (but not send) | ✓ |
| Send chat messages | Anonymous can type in chat | |
| See collaborator cursors | View cursor positions and selections (with delay) | ✓ |
| Sign-up CTA in room | Show a sign-up banner inside the room view | ✓ |

**User's choice:** View delayed editor, View chat messages, See collaborator cursors, Sign-up CTA in room
**Notes:** Anonymous users get a read-only experience. Cannot send messages.

| Option | Description | Selected |
|--------|-------------|----------|
| Persistent subtle badge (Recommended) | Small "Sign up to edit" button in toolbar, always visible | ✓ |
| Delayed banner after ~30s | Appears after 30 seconds of spectating | |
| One-time overlay on first visit | Full-screen overlay that appears once and can be dismissed | |

**User's choice:** Persistent subtle badge
**Notes:** Non-intrusive but always present. No blocking overlays.

| Option | Description | Selected |
|--------|-------------|----------|
| Session-based anonymous ID (Recommended) | UUID stored in cookie/localStorage for event tracking | ✓ |
| No tracking — fully ephemeral | No persistent identifier, each page load is fresh | |
| Guest username with tracking | Temporary guest username + backend tracking | |

**User's choice:** Session-based anonymous ID
**Notes:** Survives page refresh but not browser clearing. No backend user record.

---

## Execution Output UX

| Option | Description | Selected |
|--------|-------------|----------|
| Bottom panel (Recommended) | Collapsible bottom panel showing stdout/stderr/exit code/time | ✓ |
| Editor overlay | Output overlays on top of the editor | |
| Side panel | Output in a side panel next to the code | |

**User's choice:** Bottom panel
**Notes:** Familiar terminal-style panel.

| Option | Description | Selected |
|--------|-------------|----------|
| Latest run only (Recommended) | Each new run replaces previous output | ✓ |
| Run history with tabs/scroll | Output accumulates with dividers between runs | |

**User's choice:** Latest run only
**Notes:** Clean and simple for MVP.

| Option | Description | Selected |
|--------|-------------|----------|
| Editor toolbar (Recommended) | Run button and language selector in the top toolbar | ✓ |
| Execution panel header | Run button in the execution panel itself | |
| Floating button over editor | Floating button overlayed on the editor | |

**User's choice:** Editor toolbar
**Notes:** Always visible, natural position.

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — independent execution (Recommended) | All participants run in own sandbox with own rate limits | ✓ |
| Owner/collaborator only | Only certain roles can execute code | |

**User's choice:** Yes — independent execution
**Notes:** Spectators can experiment with the code without affecting the main document.

---

## Chat Message UX

| Option | Description | Selected |
|--------|-------------|----------|
| Plain text + code blocks (Recommended) | Markdown-style code blocks with syntax highlighting | ✓ |
| Plain text only | Simple text messages without formatting | |

**User's choice:** Plain text + code blocks
**Notes:** Natural for a coding platform — users will want to share snippets in chat.

| Option | Description | Selected |
|--------|-------------|----------|
| Inline emoji picker on hover | Click message → emoji picker → select emoji → reaction appears below | |
| Quick reaction buttons | 6-8 commonly-used emoji buttons (👍❤️😂🎉🔥🚀) below each message | ✓ |
| Emoji in message text only | Users type emoji in message text, no separate reaction system | |

**User's choice:** Quick reaction buttons
**Notes:** One-click reactions, no emoji picker complexity for MVP.

| Option | Description | Selected |
|--------|-------------|----------|
| Latest 50 + infinite scroll (Recommended) | Load most recent 50 on join, scroll up for older | ✓ |
| Load all messages | Fetch entire chat history on join | |
| Pagination with page numbers | Show latest page with page navigation | |

**User's choice:** Latest 50 + infinite scroll
**Notes:** Light initial load, familiar infinite scroll pattern.

| Option | Description | Selected |
|--------|-------------|----------|
| Enter to send, Shift+Enter newline (Recommended) | Standard messaging app pattern | ✓ |
| Button-send only | Textarea with send button | |

**User's choice:** Enter to send, Shift+Enter newline
**Notes:** Familiar, fast, prevents accidental sends? No — user explicitly chose this.

---

## AI Ghost Text

| Option | Description | Selected |
|--------|-------------|----------|
| Inline faded ghost text (Recommended) | Predicted code appears as faded text inline after cursor (Copilot-style) | ✓ |
| Below-cursor suggestion widget | Suggestion widget below the current line | |

**User's choice:** Inline faded ghost text
**Notes:** Copilot-style experience users are familiar with.

| Option | Description | Selected |
|--------|-------------|----------|
| Pause-based (Recommended) | Appears after ~300ms typing pause | ✓ |
| Real-time as-you-type | Continuously updates as user types | |
| Manual trigger (Ctrl+Space) | Only on explicit keyboard shortcut | |

**User's choice:** Pause-based
**Notes:** Doesn't interrupt active typing. Balances responsiveness with API cost.

| Option | Description | Selected |
|--------|-------------|----------|
| Tab to accept, type to dismiss (Recommended) | Standard Copilot behavior | ✓ |
| Tab to accept, Escape to dismiss | More explicit dismissal | |

**User's choice:** Tab to accept, type to dismiss
**Notes:** Minimal learning curve for users familiar with Copilot.

| Option | Description | Selected |
|--------|-------------|----------|
| Single-line + multi-line (Recommended) | Ghost text predicts current line OR multi-line blocks | ✓ |
| Single-line only | Only predicts remainder of current line | |

**User's choice:** Single-line + multi-line
**Notes:** More useful completions, higher API cost per request — managed via queuing.

---

## Room Creation Flow — Round 1

| Option | Description | Selected |
|--------|-------------|----------|
| Single-page form (Recommended) | All fields on one page: title, description, type, language, tags | ✓ |
| Two-step wizard | Step 1: basics, Step 2: optional settings | |

**User's choice:** Single-page form
**Notes:** Fastest path to creating a room.

| Option | Description | Selected |
|--------|-------------|----------|
| Title + type required, rest optional (Recommended) | Only title and room type mandatory | ✓ |
| Title, type, language required | Language also mandatory (editor needs it) | |

**User's choice:** Title + type required
**Notes:** Minimizes friction. Language defaults can be set later.

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-redirect to room (Recommended) | Immediately enter the room after creation | ✓ |
| Show room details with share options | Confirmation page with invite link and settings summary | |

**User's choice:** Auto-redirect to room
**Notes:** Brief copy-invite-link toast shown after creation.

| Option | Description | Selected |
|--------|-------------|----------|
| Redirect to sign up (Recommended) | Anonymous clicks Create Room → sign-up page → back to creation | ✓ |
| Show form but require auth on submit | Anonymous fills form, gets prompted on submit | |

**User's choice:** Redirect to sign up
**Notes:** Simplifies the flow — no form data to persist.

## Room Creation Flow — Round 2

| Option | Description | Selected |
|--------|-------------|----------|
| Radio/button group with descriptions (Recommended) | Each room type as selectable card with explanation | |
| Simple dropdown | Dropdown with room type names | |

**User's choice (Other):** "any modern style button or whichever looks good"
**Notes:** Discretion to implementer — pick a clean, modern UI component.

| Option | Description | Selected |
|--------|-------------|----------|
| No defaults — blank form (Recommended) | Starts empty, neutral defaults | ✓ |
| Pre-filled defaults | Public room, JavaScript, empty description | |

**User's choice:** No defaults — blank form
**Notes:** Clean slate, user fills what they want.

---

## Claude's Discretion

- Specific CSS/design for room type selector (per user: "any modern style button or whichever looks good")
- Specific Monaco Editor configuration (theme, minimap, font size defaults)
- Specific color choices for animated delay indicator
- Rate limit values for Judge0 execution (within free-tier constraints)

## Deferred Ideas

None.
