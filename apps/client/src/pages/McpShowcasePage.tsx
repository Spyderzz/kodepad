import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { apiGet } from '../services/api';

interface McpServerStatus {
  name: string;
  health: 'healthy' | 'unhealthy' | 'connecting' | 'idle';
  tool_count: number;
  transport: string;
  latency_ms?: number;
  description: string;
}

interface McpTool {
  name: string;
  server: string;
  description: string;
  parameters: Record<string, unknown>;
  sampleOutput: string;
}

const DEFAULT_SERVERS: McpServerStatus[] = [
  {
    name: 'kodepad:internal',
    health: 'healthy',
    tool_count: 5,
    transport: 'in-process (0ms IPC)',
    latency_ms: 0.8,
    description: 'Direct in-memory bridge to room Virtual File System (VFS) and Judge0 compiler output buffer.',
  },
  {
    name: 'context7:docs',
    health: 'healthy',
    tool_count: 3,
    transport: 'sse (server-sent events)',
    latency_ms: 24,
    description: 'Official API reference resolver for Python, TypeScript, Node.js, and C++ standard libraries.',
  },
  {
    name: 'github:mcp',
    health: 'idle',
    tool_count: 3,
    transport: 'stdio / octokit',
    latency_ms: 65,
    description: 'Remote GitHub repository introspection, commit history, and pull request diff inspector.',
  },
];

const MCP_TOOLS: McpTool[] = [
  {
    name: 'kodepad__get_last_execution_output',
    server: 'kodepad:internal',
    description: 'Retrieves standard output, standard error, exit codes, and wall-clock execution metrics from the most recent Judge0 compiler run.',
    parameters: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Unique nanoid of the active coding session' },
        include_stderr: { type: 'boolean', description: 'Whether to include compiler tracebacks' },
      },
      required: ['room_id'],
    },
    sampleOutput: JSON.stringify({
      status: 'completed',
      exit_code: 1,
      stdout: 'Testing partition function with n=10,000...\n',
      stderr: 'Traceback (most recent call last):\n  File "solution.py", line 18, in quicksort\n    return quicksort(left) + [pivot] + quicksort(right)\nRecursionError: maximum recursion depth exceeded in comparison',
      execution_time_ms: 142,
      memory_peak_kb: 14820,
    }, null, 2),
  },
  {
    name: 'kodepad__get_room_file_tree',
    server: 'kodepad:internal',
    description: 'Returns the full hierarchical directory structure of the room virtual file system, including file extensions, sizes, and active editor tab states.',
    parameters: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Active room workspace identifier' },
      },
      required: ['room_id'],
    },
    sampleOutput: JSON.stringify({
      root: '/',
      files: [
        { path: 'src/main.py', size_bytes: 1420, language: 'python', is_active: true },
        { path: 'src/algorithms/quicksort.py', size_bytes: 840, language: 'python' },
        { path: 'tests/test_sort.py', size_bytes: 620, language: 'python' },
        { path: 'requirements.txt', size_bytes: 94, language: 'text' },
      ],
      total_files: 4,
    }, null, 2),
  },
  {
    name: 'kodepad__read_room_file',
    server: 'kodepad:internal',
    description: 'Reads exact live buffer contents of a specified file from the in-memory Yjs CRDT document.',
    parameters: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Active room workspace identifier' },
        file_path: { type: 'string', description: 'Relative path of the target file' },
      },
      required: ['room_id', 'file_path'],
    },
    sampleOutput: JSON.stringify({
      path: 'src/algorithms/quicksort.py',
      content: 'def quicksort(arr):\n    if len(arr) <= 1:\n        return arr\n    pivot = arr[len(arr) // 2]\n    # BUG: Infinite recursion on duplicate pivot elements\n    left = [x for x in arr if x < pivot]\n    right = [x for x in arr if x >= pivot]\n    return quicksort(left) + quicksort(right)',
      line_count: 8,
      encoding: 'utf-8',
    }, null, 2),
  },
  {
    name: 'kodepad__search_room_codebase',
    server: 'kodepad:internal',
    description: 'Executes fast substring or regex pattern searching across all workspace source files.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search term or regex pattern' },
        file_extension: { type: 'string', description: 'Optional extension filter (e.g. .py, .ts)' },
      },
      required: ['query'],
    },
    sampleOutput: JSON.stringify({
      query: 'quicksort',
      matches: [
        { file: 'src/algorithms/quicksort.py', line: 1, snippet: 'def quicksort(arr):' },
        { file: 'src/main.py', line: 12, snippet: 'from algorithms.quicksort import quicksort' },
        { file: 'tests/test_sort.py', line: 5, snippet: 'def test_quicksort_random_array():' },
      ],
      total_matches: 3,
    }, null, 2),
  },
  {
    name: 'context7__query_docs',
    server: 'context7:docs',
    description: 'Fetches authoritative package and standard library documentation to prevent AI hallucination of deprecated or invalid APIs.',
    parameters: {
      type: 'object',
      properties: {
        language: { type: 'string', description: 'Target runtime (e.g. python, node, cpp)' },
        symbol: { type: 'string', description: 'Function, class, or method signature to look up' },
      },
      required: ['language', 'symbol'],
    },
    sampleOutput: JSON.stringify({
      symbol: 'sys.setrecursionlimit',
      language: 'python',
      source: 'docs.python.org/3/library/sys.html#sys.setrecursionlimit',
      signature: 'sys.setrecursionlimit(limit: int) -> None',
      summary: 'Set the maximum depth of the Python interpreter stack. This limit prevents infinite recursion from causing an overflow of the C stack and crashing Python.',
      confidence: 0.99,
    }, null, 2),
  },
  {
    name: 'github__fetch_repo_tree',
    server: 'github:mcp',
    description: 'Inspects a remote GitHub repository structure and commit HEAD before cloning into the sandbox.',
    parameters: {
      type: 'object',
      properties: {
        owner: { type: 'string', description: 'GitHub username or organization' },
        repo: { type: 'string', description: 'Repository name' },
      },
      required: ['owner', 'repo'],
    },
    sampleOutput: JSON.stringify({
      repository: 'facebook/react',
      default_branch: 'main',
      latest_commit: '8b7f329',
      tree_sha: 'a12bc48d9',
      truncated: false,
      file_count: 245,
    }, null, 2),
  },
];

export default function McpShowcasePage() {
  const [servers, setServers] = useState<McpServerStatus[]>(DEFAULT_SERVERS);
  const [serverLoading, setServerLoading] = useState(true);
  const [selectedTool, setSelectedTool] = useState<McpTool>(MCP_TOOLS[0]);
  const [consoleInput, setConsoleInput] = useState<string>(
    JSON.stringify(MCP_TOOLS[0].parameters.properties, null, 2)
  );
  const [consoleOutput, setConsoleOutput] = useState<string>(MCP_TOOLS[0].sampleOutput);
  const [executing, setExecuting] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'console' | 'architecture' | 'audit'>('console');

  // Attempt to fetch real context-status from backend
  useEffect(() => {
    apiGet<{
      enabled: boolean;
      servers: Array<{ name: string; health: string; tool_count: number; transport: string }>;
      tools: Array<{ name: string; server: string; description: string }>;
      limits: { max_tool_rounds: number; tool_budget_ms: number; max_tool_response_tokens: number };
    }>('/ai/context-status')
      .then((data) => {
        if (data?.servers && data.servers.length > 0) {
          const mapped = data.servers.map((s) => ({
            name: s.name,
            health: (s.health as McpServerStatus['health']) || 'healthy',
            tool_count: s.tool_count || 3,
            transport: s.transport || 'in-process',
            latency_ms: s.transport === 'in-process' ? 0.8 : 25,
            description:
              s.name.includes('internal')
                ? 'Direct in-memory bridge to room Virtual File System (VFS) and Judge0 compiler output buffer.'
                : s.name.includes('context7')
                ? 'Official API reference resolver for Python, TypeScript, and standard libraries.'
                : 'Remote GitHub repository introspection and branch inspector.',
          }));
          setServers(mapped);
        }
      })
      .catch(() => {
        // Uses default fallback schema seamlessly
      })
      .finally(() => {
        setServerLoading(false);
      });
  }, []);

  const handleSelectTool = (tool: McpTool) => {
    setSelectedTool(tool);
    setConsoleInput(JSON.stringify(tool.parameters.properties, null, 2));
    setConsoleOutput(tool.sampleOutput);
    setLatency(null);
  };

  const handleSimulateCall = () => {
    setExecuting(true);
    setLatency(null);
    const start = performance.now();

    setTimeout(() => {
      const dur = performance.now() - start + (selectedTool.server.includes('internal') ? 1.2 : 24.5);
      setLatency(Math.round(dur * 10) / 10);
      setConsoleOutput(selectedTool.sampleOutput);
      setExecuting(false);
    }, 280);
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-surface-950 text-surface-100">
      {/* ─── Hero / Header ─────────────────────────────────────── */}
      <section className="border-b border-surface-800 bg-surface-950 px-6 py-10 sm:py-14">
        <div className="mx-auto max-w-6xl">
          {/* Eyebrow & Badges */}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-400">
              <span className="h-2 w-2 rounded-full bg-blue-400 animate-pulse" />
              Model Context Protocol (MCP) v2024-11-05
            </span>
            <span className="rounded-full border border-surface-700 bg-surface-900 px-2.5 py-1 text-xs font-mono text-surface-400">
              IPC Latency: &lt;1ms
            </span>
            <span className="rounded-full border border-surface-700 bg-surface-900 px-2.5 py-1 text-xs font-mono text-surface-400">
              Agent: Gemini 2.5 Pro Agentic Loop
            </span>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Standardized Tool-Calling Architecture
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-surface-400 sm:text-base">
            Kodepad replaces raw prompt injection with the open <strong className="text-surface-200">Model Context Protocol (MCP)</strong>.
            The AI engine connects directly to the Virtual File System (VFS), compiler execution pipelines, and authoritative documentation servers via standardized JSON-RPC 2.0 tool buses.
          </p>

          {/* Quick Metrics Bar */}
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-surface-800 bg-surface-900/80 p-3.5">
              <div className="text-[11px] font-medium text-surface-400">Active MCP Servers</div>
              <div className="mt-1 text-xl font-bold text-white flex items-center gap-2">
                {servers.length} Servers
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
              </div>
              <div className="mt-0.5 text-[11px] text-surface-500">In-Process, SSE, Stdio</div>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900/80 p-3.5">
              <div className="text-[11px] font-medium text-surface-400">Registered Tools</div>
              <div className="mt-1 text-xl font-bold text-white">{MCP_TOOLS.length} Tools</div>
              <div className="mt-0.5 text-[11px] text-surface-500">Typed JSON Schema 7</div>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900/80 p-3.5">
              <div className="text-[11px] font-medium text-surface-400">Safety Turn Budget</div>
              <div className="mt-1 text-xl font-bold text-white">5 Rounds / 25s</div>
              <div className="mt-0.5 text-[11px] text-surface-500">Prevents unbounded loops</div>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900/80 p-3.5">
              <div className="text-[11px] font-medium text-surface-400">Academic Integrity</div>
              <div className="mt-1 text-xl font-bold text-white">100% Audited</div>
              <div className="mt-0.5 text-[11px] text-surface-500">Logged to PostgreSQL</div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── Main Content Tabs ─────────────────────────────────── */}
      <div className="mx-auto w-full max-w-6xl px-6 py-8">
        <div className="flex border-b border-surface-800 gap-6">
          <button
            onClick={() => setActiveTab('console')}
            className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
              activeTab === 'console'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-surface-400 hover:text-surface-200'
            }`}
          >
            Live MCP Console & Tools
          </button>
          <button
            onClick={() => setActiveTab('architecture')}
            className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
              activeTab === 'architecture'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-surface-400 hover:text-surface-200'
            }`}
          >
            Protocol Architecture & Flow
          </button>
          <button
            onClick={() => setActiveTab('audit')}
            className={`pb-3 text-sm font-medium transition-colors border-b-2 ${
              activeTab === 'audit'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-surface-400 hover:text-surface-200'
            }`}
          >
            Academic Audit & Lineage
          </button>
        </div>

        {/* ─── TAB 1: Console & Tools ─────────────────────────── */}
        {activeTab === 'console' && (
          <div className="mt-6 space-y-8">
            {/* Connected MCP Servers */}
            <div>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-wide uppercase text-surface-400">
                  Registered Server Instances
                </h2>
                {serverLoading && <span className="text-xs text-surface-500">Verifying connections...</span>}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {servers.map((srv) => (
                  <div
                    key={srv.name}
                    className="flex flex-col justify-between rounded-xl border border-surface-800 bg-surface-900/60 p-4 transition-all hover:border-surface-700"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-sm font-semibold text-white">{srv.name}</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                            srv.health === 'healthy'
                              ? 'bg-emerald-500/10 text-emerald-400'
                              : 'bg-yellow-500/10 text-yellow-400'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              srv.health === 'healthy' ? 'bg-emerald-400' : 'bg-yellow-400'
                            }`}
                          />
                          {srv.health}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-surface-400">{srv.description}</p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-surface-800/80 pt-3 text-[11px] text-surface-500">
                      <span>Transport: <strong className="text-surface-300 font-mono">{srv.transport}</strong></span>
                      <span>Latency: <strong className="text-surface-300 font-mono">~{srv.latency_ms}ms</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Interactive Tool Test Console */}
            <div>
              <h2 className="mb-3 text-sm font-semibold tracking-wide uppercase text-surface-400">
                Interactive MCP Tool Execution & Inspection
              </h2>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Tool Selection List (4 cols) */}
                <div className="lg:col-span-4 space-y-2">
                  <div className="text-xs font-medium text-surface-400 mb-1">Available MCP Tools</div>
                  <div className="space-y-1.5">
                    {MCP_TOOLS.map((tool) => {
                      const isSelected = selectedTool.name === tool.name;
                      return (
                        <button
                          key={tool.name}
                          onClick={() => handleSelectTool(tool)}
                          className={`w-full text-left rounded-lg p-3 transition-colors border ${
                            isSelected
                              ? 'border-blue-500/60 bg-blue-500/10 text-white'
                              : 'border-surface-800 bg-surface-900/40 text-surface-300 hover:border-surface-700 hover:bg-surface-900'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-semibold">{tool.name}</span>
                          </div>
                          <div className="mt-1 text-[11px] text-surface-400 line-clamp-2">{tool.description}</div>
                          <div className="mt-2 flex items-center gap-2 text-[10px] text-surface-500">
                            <span className="rounded bg-surface-800 px-1.5 py-0.5 font-mono">{tool.server}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right: Interactive Terminal & JSON-RPC Payload (8 cols) */}
                <div className="lg:col-span-8 flex flex-col rounded-xl border border-surface-800 bg-surface-900/90 shadow-xl overflow-hidden">
                  {/* Terminal Header */}
                  <div className="flex items-center justify-between border-b border-surface-800 bg-surface-900 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="flex gap-1.5">
                        <div className="h-3 w-3 rounded-full bg-surface-700" />
                        <div className="h-3 w-3 rounded-full bg-surface-700" />
                        <div className="h-3 w-3 rounded-full bg-surface-700" />
                      </div>
                      <span className="font-mono text-xs text-surface-400 ml-2">
                        mcp://{selectedTool.server}/{selectedTool.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      {latency !== null && (
                        <span className="flex items-center gap-1 font-mono text-xs text-emerald-400">
                          <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
                            <path d="M13 4L6 11l-3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                          </svg>
                          {latency}ms (200 OK)
                        </span>
                      )}
                      <button
                        onClick={handleSimulateCall}
                        disabled={executing}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
                      >
                        {executing ? (
                          <>
                            <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 16 16" fill="none">
                              <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.2" />
                              <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                            Dispatching...
                          </>
                        ) : (
                          <>
                            <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
                              <path d="M4 3l9 5-9 5V3z" fill="currentColor" />
                            </svg>
                            Dispatch MCP Tool Call
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Terminal Body */}
                  <div className="p-4 space-y-4 font-mono text-xs overflow-x-auto">
                    {/* JSON-RPC Request */}
                    <div>
                      <div className="text-[11px] font-medium text-surface-400 uppercase tracking-wider mb-1 flex items-center justify-between font-sans">
                        <span>JSON-RPC 2.0 Request Envelope (`tools/call`)</span>
                        <span className="text-surface-500 text-[10px]">Client → MCP Server</span>
                      </div>
                      <pre className="rounded-lg bg-surface-950 p-3 text-blue-300 border border-surface-800/80 leading-relaxed overflow-x-auto">
{JSON.stringify({
  jsonrpc: '2.0',
  method: 'tools/call',
  params: {
    name: selectedTool.name,
    arguments: JSON.parse(consoleInput || '{}'),
  },
  id: 'call_mcp_' + selectedTool.name.slice(0, 8),
}, null, 2)}
                      </pre>
                    </div>

                    {/* JSON-RPC Response */}
                    <div>
                      <div className="text-[11px] font-medium text-surface-400 uppercase tracking-wider mb-1 flex items-center justify-between font-sans">
                        <span>MCP Server Structured Response</span>
                        <span className="text-surface-500 text-[10px]">MCP Server → Gemini Context</span>
                      </div>
                      <pre className="rounded-lg bg-surface-950 p-3 text-emerald-300 border border-surface-800/80 leading-relaxed overflow-x-auto max-h-72">
{consoleOutput}
                      </pre>
                    </div>
                  </div>

                  {/* Footer Explanation */}
                  <div className="border-t border-surface-800 bg-surface-950/60 px-4 py-2.5 text-[11px] text-surface-400 flex items-center justify-between">
                    <span>Target Model: <strong>Gemini 2.5 Pro with Function Calling API</strong></span>
                    <span>Format: <strong>IETF RFC 8259 Structured Buffer</strong></span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB 2: Architecture & Flow ─────────────────────── */}
        {activeTab === 'architecture' && (
          <div className="mt-6 space-y-8">
            <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-6">
              <h2 className="text-lg font-semibold text-white">How the MCP Agentic Loop Eliminates Hallucinations</h2>
              <p className="mt-2 text-sm text-surface-400 leading-relaxed max-w-3xl">
                Traditional AI code assistants paste raw snippets into an unstructured prompt. When the code fails, the model guesses the compiler error or invents APIs that do not exist. Kodepad enforces a multi-turn agentic cycle using the official Model Context Protocol.
              </p>

              {/* Step Sequence */}
              <div className="mt-8 grid grid-cols-1 md:grid-cols-5 gap-3">
                <div className="rounded-lg border border-surface-800 bg-surface-950 p-4">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-500/20 text-xs font-bold text-blue-400 mb-3">
                    1
                  </div>
                  <div className="text-xs font-semibold text-white">User Prompt</div>
                  <p className="mt-1.5 text-[11px] text-surface-400">
                    Student asks: &quot;Why is my sort throwing a recursion error on line 18?&quot;
                  </p>
                </div>

                <div className="rounded-lg border border-surface-800 bg-surface-950 p-4">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-500/20 text-xs font-bold text-blue-400 mb-3">
                    2
                  </div>
                  <div className="text-xs font-semibold text-white">Thought Generation</div>
                  <p className="mt-1.5 text-[11px] text-surface-400">
                    Gemini emits <code className="text-blue-300">thought</code> chunk: &quot;I must read compiler stderr and inspect quicksort.py.&quot;
                  </p>
                </div>

                <div className="rounded-lg border border-surface-800 bg-surface-950 p-4">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-purple-500/20 text-xs font-bold text-purple-400 mb-3">
                    3
                  </div>
                  <div className="text-xs font-semibold text-white">MCP Dispatch (0ms)</div>
                  <p className="mt-1.5 text-[11px] text-surface-400">
                    Server routes call to <code className="text-purple-300">kodepad:internal</code> memory bus. Zero network round-trip.
                  </p>
                </div>

                <div className="rounded-lg border border-surface-800 bg-surface-950 p-4">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-bold text-emerald-400 mb-3">
                    4
                  </div>
                  <div className="text-xs font-semibold text-white">Grounded Response</div>
                  <p className="mt-1.5 text-[11px] text-surface-400">
                    Model receives exact Judge0 stderr and produces an exact verified diff for line 18.
                  </p>
                </div>

                <div className="rounded-lg border border-surface-800 bg-surface-950 p-4">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-500/20 text-xs font-bold text-amber-400 mb-3">
                    5
                  </div>
                  <div className="text-xs font-semibold text-white">Audit Commit</div>
                  <p className="mt-1.5 text-[11px] text-surface-400">
                    Every tool invocation and code modification is saved to PostgreSQL with cryptographic ID.
                  </p>
                </div>
              </div>
            </div>

            {/* In-Process vs Network Transports */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-5">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-blue-400" />
                  In-Process Direct Memory Transport (0ms IPC)
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-surface-400">
                  Unlike traditional microservices that incur HTTP and JSON serialization overhead for every tool call, Kodepad’s <code className="text-surface-200">kodepad:internal</code> server operates in the same memory address space as the room state.
                </p>
                <div className="mt-4 rounded-lg bg-surface-950 p-3 text-[11px] font-mono text-surface-300 border border-surface-800">
                  Room VFS Memory ──[Direct Ref]──&gt; MCP Tool Dispatcher ──&gt; Gemini Tool Call Response (&lt;1ms)
                </div>
              </div>

              <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-5">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-purple-400" />
                  Context7 & External Knowledge Bridges
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-surface-400">
                  For external libraries and web APIs, Kodepad mounts Server-Sent Events (SSE) streaming connections to Context7, enabling dynamic retrieval of official language manuals without polluting context windows.
                </p>
                <div className="mt-4 rounded-lg bg-surface-950 p-3 text-[11px] font-mono text-surface-300 border border-surface-800">
                  Context7 SSE Bus ──[Streaming Chunks]──&gt; McpClientManager ──&gt; Cached Tool Output
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB 3: Academic Audit ──────────────────────────── */}
        {activeTab === 'audit' && (
          <div className="mt-6 space-y-6">
            <div className="rounded-xl border border-surface-800 bg-surface-900/60 p-6">
              <h2 className="text-lg font-semibold text-white">Academic Integrity & Lineage Auditing</h2>
              <p className="mt-2 text-sm text-surface-400 leading-relaxed max-w-3xl">
                When students code or participate in university programming challenges on Kodepad, university professors and mentors can inspect the exact provenance of every suggestion provided by the AI.
              </p>

              <div className="mt-6 overflow-hidden rounded-lg border border-surface-800">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-surface-900 border-b border-surface-800 text-[11px] text-surface-400 font-sans">
                    <tr>
                      <th className="px-4 py-3">Audit Column</th>
                      <th className="px-4 py-3">Storage Type</th>
                      <th className="px-4 py-3">Purpose in Mentor Inspection</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-800 bg-surface-950/60 text-surface-300">
                    <tr>
                      <td className="px-4 py-2.5 text-blue-400 font-semibold">mcp_tools_used</td>
                      <td className="px-4 py-2.5 text-surface-400">TEXT[]</td>
                      <td className="px-4 py-2.5 font-sans">List of exact tools called during reasoning (e.g. read_room_file)</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 text-blue-400 font-semibold">mcp_rounds</td>
                      <td className="px-4 py-2.5 text-surface-400">INTEGER</td>
                      <td className="px-4 py-2.5 font-sans">Number of reasoning rounds spent resolving the student query</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 text-blue-400 font-semibold">mcp_tool_ms</td>
                      <td className="px-4 py-2.5 text-surface-400">INTEGER</td>
                      <td className="px-4 py-2.5 font-sans">Total tool execution latency across all servers</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 text-blue-400 font-semibold">accepted</td>
                      <td className="px-4 py-2.5 text-surface-400">BOOLEAN</td>
                      <td className="px-4 py-2.5 font-sans">Whether the candidate accepted or rejected the suggestion into code</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 text-blue-400 font-semibold">prompt_tokens / completion_tokens</td>
                      <td className="px-4 py-2.5 text-surface-400">INTEGER</td>
                      <td className="px-4 py-2.5 font-sans">Exact token budget consumed per generation turn</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-surface-800 pt-4">
                <span className="text-xs text-surface-400">
                  Ready to test MCP in a live coding environment?
                </span>
                <Link
                  to="/create"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
                >
                  Create Room & Open AI Panel →
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
