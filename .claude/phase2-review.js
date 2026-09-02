export const meta = {
  name: 'phase2-review',
  description: 'Review all 6 Phase 2 plans for completeness, edge cases, and issues',
  phases: [
    { title: 'Review Plans', detail: 'Spawning parallel reviewers for each plan' },
    { title: 'Synthesize', detail: 'Compiling all findings' },
  ],
}

phase('Review Plans')

const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    plan: { type: 'string' },
    overallHealth: { type: 'string', enum: ['green-good', 'yellow-needs-work', 'red-broken'] },
    requirementStatus: {
      type: 'object',
      additionalProperties: { type: 'string', enum: ['met', 'missing', 'partial'] }
    },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          severity: { type: 'string', enum: ['critical', 'major', 'minor'] },
          title: { type: 'string' },
          description: { type: 'string' },
          codeEvidence: { type: 'string' }
        }
      }
    },
    missingTests: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' }
  },
  required: ['plan', 'overallHealth', 'requirementStatus', 'issues', 'summary']
}

const reviewPlan = async (planNum, label, files, requirements) => {
  const fileContents = await parallel(files.map(f => () =>
    agent('Read and summarize the structure and key logic of this file: ' + f, {
      label: 'read:' + f.split('/').pop(),
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          exports: { type: 'array', items: { type: 'string' } },
          keyLogic: { type: 'string' },
          todoFlags: { type: 'array', items: { type: 'string' } },
          errorHandling: { type: 'string' }
        },
        required: ['summary', 'exports', 'keyLogic', 'todoFlags', 'errorHandling']
      }
    })
  ))

  const fileSummaries = fileContents.filter(Boolean).map(f =>
    'File: ' + f.summary + '\nExports: ' + f.exports.join(', ') + '\nKey logic: ' + f.keyLogic + '\nTODO/FIXME: ' + f.todoFlags.join(', ') + '\nError handling: ' + f.errorHandling
  ).join('\n---\n')

  return agent(
    'You are reviewing Plan ' + planNum + ': ' + label + ' in Kodepad.\n\n' +
    'Files reviewed:\n' + files.join('\n') + '\n\n' +
    'File analysis:\n' + fileSummaries + '\n\n' +
    'Requirements to check:\n' + requirements + '\n\n' +
    'Review checklist:\n' +
    '1. Completeness - does the implementation satisfy all listed requirements?\n' +
    '2. Error handling - are there missing try/catch, error states, or unhandled failures?\n' +
    '3. Edge cases - empty states, race conditions, concurrent access, invalid input?\n' +
    '4. Security - auth checks, input validation, rate limiting?\n' +
    '5. Gaps - TODO/FIXME/HACK markers, commented-out code, placeholders?\n' +
    '6. Type safety - proper TypeScript, no loose typing?\n\n' +
    'Return a structured review. Be thorough and adversarial - assume nothing works until you see evidence.',
    { label: 'review-plan-' + planNum, phase: 'Review Plans', schema: FINDINGS_SCHEMA }
  )
}

const reviews = await parallel([
  () => reviewPlan('2.1', 'Multi-File Editor',
    ['apps/server/src/routes/vfs.ts', 'apps/server/src/ws/index.ts', 'apps/client/src/hooks/useYjs.ts', 'apps/client/src/components/editor/FileTabs.tsx', 'apps/client/src/components/editor/FileTree.tsx', 'apps/client/src/components/editor/MonacoEditor.tsx', 'packages/shared/src/types.ts'],
    '- MULTI-01: Yjs VFS with YMap for file metadata + per-file YText\n' +
    '- MULTI-02: File CRUD (create, rename, delete within room)\n' +
    '- File tree component with lazy loading\n' +
    '- Open file tabs with dirty indicators\n' +
    '- Proper Monaco integration with multi-file switching'
  ),

  () => reviewPlan('2.2', 'Contribution/Approval Flow',
    ['apps/server/src/routes/contributions.ts', 'apps/server/src/services/contributions.ts', 'apps/server/src/ws/shadowHandler.ts', 'apps/server/src/ws/roomState.ts', 'apps/client/src/components/room/ContributionPanel.tsx', 'apps/client/src/components/room/DiffReview.tsx', 'apps/server/src/__tests__/contributions.test.ts'],
    '- CONTRIB-01: Spectator can request to contribute (owner gets notification)\n' +
    '- CONTRIB-02: Shadow document created (forked YDoc via encodeStateAsUpdate + applyUpdate)\n' +
    '- CONTRIB-03: Diff computation between shadow and main doc\n' +
    '- CONTRIB-04: Owner approve/reject with 30-min TTL\n' +
    '- CONTRIB-05: Approved changes merge into main YDoc\n' +
    '- CONTRIB-06: Auto-promote spectator to collaborator after N approved'
  ),

  () => reviewPlan('2.3', 'AI Code Assistance',
    ['apps/server/src/routes/ai.ts', 'apps/server/src/services/gemini.ts', 'apps/client/src/components/ai/AIPanel.tsx'],
    '- AI-04: Explain selected code (Gemini Flash, SSE streaming)\n' +
    '- AI-05: Suggest fix for error (Gemini Flash, SSE streaming)\n' +
    '- AI-06: Generate unit tests for selected function (Gemini Flash, SSE streaming)\n' +
    '- AI-07: AI-generated code amber gutter icon + tooltip in Monaco'
  ),

  () => reviewPlan('2.4', 'College Verification',
    ['apps/server/src/routes/colleges.ts', 'apps/server/src/services/college.ts', 'apps/server/src/services/resend.ts', 'apps/server/src/db/schema.ts', 'apps/client/src/components/room/CollegeVerification.tsx', 'apps/server/src/__tests__/college.test.ts'],
    '- COLLEGE-01: Student .edu email OTP via Resend\n' +
    '- COLLEGE-02: Institution registration via DNS domain proof\n' +
    '- COLLEGE-03: Platform admin approve/reject college registrations\n' +
    '- COLLEGE-04: College-scoped rooms (only verified students can join)\n' +
    '- COLLEGE-05: Schema for colleges, verification codes'
  ),

  () => reviewPlan('2.5', 'GitHub Import',
    ['apps/server/src/routes/github.ts', 'apps/server/src/services/github.ts', 'apps/client/src/components/room/GitHubImport.tsx', 'apps/server/src/__tests__/github.test.ts'],
    '- GITHUB-01: Import public repo via GitHub API into room VFS\n' +
    '- Lazy-loaded file tree from imported repo'
  ),

  () => reviewPlan('2.6', 'Room Discovery',
    ['apps/server/src/routes/discovery.ts', 'apps/server/src/services/discovery.ts', 'apps/client/src/pages/HomePage.tsx', 'apps/server/src/__tests__/discovery.test.ts'],
    '- ROOM-14: Room discovery feed (Live Now, Trending, My College, Tutorials)\n' +
    '- ROOM-15: Filter/search rooms by language, tag, college\n' +
    '- Trending score calculation (Redis sorted set, 60s refresh)\n' +
    '- Room cards with preview info'
  ),
])

phase('Synthesize')

const allIssues = reviews.filter(Boolean).flatMap(r => r.issues)
const criticalIssues = allIssues.filter(i => i.severity === 'critical')
const majorIssues = allIssues.filter(i => i.severity === 'major')
const allPlansHealth = reviews.filter(Boolean).map(r => r.plan + ': ' + r.overallHealth).join('\n')

const synthesis = await agent(
  'Synthesize these Phase 2 review results into a concise executive summary.\n\n' +
  'Individual plan reviews:\n' +
  reviews.filter(Boolean).map(r => JSON.stringify(r, null, 2)).join('\n\n') +
  '\n\nCross-cutting findings:\n' +
  '- Critical issues: ' + criticalIssues.length + '\n' +
  '- Major issues: ' + majorIssues.length + '\n' +
  '- Total issues: ' + allIssues.length + '\n\n' +
  reviews.filter(Boolean).map(r => 'Missing tests for ' + r.plan + ': ' + (r.missingTests||[]).join(', ')).filter(s => !s.endsWith(': ')).join('\n') +
  '\n\nProduce a structured summary with:\n' +
  '1. Overall verdict - is Phase 2 ready to close?\n' +
  '2. Critical blockers - must-fix before moving on (if any)\n' +
  '3. Recommendations - what to improve even if not blocking\n' +
  '4. Test gaps - what scenarios lack coverage\n' +
  '5. Action items - prioritized list of next steps',
  { phase: 'Synthesize' }
)

return {
  reviews: reviews.filter(Boolean),
  criticalIssues: criticalIssues.length,
  majorIssues: majorIssues.length,
  synthesis,
  allPlansHealth
}
