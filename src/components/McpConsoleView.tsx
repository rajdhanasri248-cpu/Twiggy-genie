import React, { useEffect, useState } from 'react';
import { Check, Copy, Play, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../api';
import type { Diet, GuardrailTestResult, McpToolInfo } from '../types';

const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

export const McpConsoleView: React.FC = () => {
  const [tools, setTools] = useState<McpToolInfo[]>([]);
  const [diet, setDiet] = useState<Diet>('veg');
  const [city, setCity] = useState('Bengaluru');
  const [budget, setBudget] = useState(500);
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [testRunning, setTestRunning] = useState(false);
  const [testSummary, setTestSummary] = useState<{
    total: number;
    passed: number;
    failed: number;
    results: GuardrailTestResult[];
  } | null>(null);

  const [evalData, setEvalData] = useState<{
    available: boolean;
    results: {
      timestamp?: string;
      mode?: 'llm' | 'deterministic' | 'hybrid';
      total_intents: number;
      passed: number;
      success_rate_pct: number;
      constraint_violations: number;
      avg_tool_calls: number;
      avg_latency_ms: number;
      total_estimated_cost_usd: number;
    } | null;
  } | null>(null);

  const mcpUrl = `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}/mcp`;

  useEffect(() => {
    void api.mcpInfo().then((d) => setTools(d.tools)).catch(() => {});
    void api.evalResults().then(setEvalData).catch(() => {});
  }, []);

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleGenerateToken = async () => {
    setTokenBusy(true);
    try {
      const res = await api.createEvalToken({
        diet,
        allergens,
        city,
        budget,
      });
      setGeneratedToken(res.token);
    } finally {
      setTokenBusy(false);
    }
  };

  const handleRunTests = async () => {
    setTestRunning(true);
    try {
      const res = await api.runGuardrailTests();
      setTestSummary(res);
    } finally {
      setTestRunning(false);
    }
  };

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const tokenPlaceholder = generatedToken ?? '<PASTE_BEARER_TOKEN>';
  const cursorSnippet = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Eval Token Generator */}
        <section className="rounded-2xl border border-line bg-surface p-6">
          <p className="font-mono text-xs uppercase tracking-wider text-accent">
            POST /api/eval/token
          </p>
          <h1 className="mt-1 text-xl font-semibold text-ink">Generate MCP Bearer Token</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Creates an isolated user profile usable immediately against{' '}
            <span className="font-mono text-ink">/mcp</span>.
          </p>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-muted">Diet</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as Diet)}
                className="w-full rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm"
              >
                <option value="veg">veg</option>
                <option value="jain">jain</option>
                <option value="eggetarian">eggetarian</option>
                <option value="nonveg">nonveg</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-muted">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-muted">Budget (₹)</label>
              <input
                type="number"
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="mb-1.5 block text-xs font-medium text-ink-muted">Allergens</label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-md border px-2 py-1 text-xs capitalize transition ${
                    allergens.includes(a)
                      ? 'border-danger bg-danger/10 font-medium text-danger'
                      : 'border-line text-ink-muted hover:text-ink'
                  }`}
                >
                  {a.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={tokenBusy}
            onClick={handleGenerateToken}
            className="mt-4 w-full rounded-lg bg-ink py-2.5 text-sm font-semibold text-white transition hover:bg-black disabled:opacity-60"
          >
            {tokenBusy ? 'Creating isolated user…' : 'Create Test User & Issue Token'}
          </button>

          {generatedToken && (
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-safe/35 bg-safe/5 px-3 py-2">
                <span className="truncate font-mono text-xs text-safe">{generatedToken}</span>
                <button
                  type="button"
                  onClick={() => copyText('token', generatedToken)}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink hover:text-accent"
                >
                  {copiedKey === 'token' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'token' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-[11px] text-ink-muted">
                Signed with <span className="font-mono text-ink">TOKEN_SECRET</span> so auth persists
                across restarts/instances when set. Carts, confirmation IDs, and orders still reset
                on container restart without a database.
              </p>
            </div>
          )}
        </section>

        {/* Live Guardrail & Trap Test Suite */}
        <section className="rounded-2xl border border-line bg-surface p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-wider text-safe">
                Live Verification
              </p>
              <h2 className="mt-1 text-xl font-semibold text-ink">Guardrail &amp; Trap Checks</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Tests allergen, Jain diet, closed kitchen, confirmation bypass, &gt;₹2,000 gate, and
                prompt-injection traps directly against server code.
              </p>
            </div>
            <button
              type="button"
              disabled={testRunning}
              onClick={handleRunTests}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              {testRunning ? 'Running…' : 'Run Tests'}
            </button>
          </div>

          {!testSummary ? (
            <div className="mt-6 rounded-xl border border-dashed border-line bg-paper/50 p-6 text-center text-xs text-ink-muted">
              Click <strong>Run Tests</strong> to execute live trap checks on the current server.
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                <span className="text-safe">
                  {testSummary.passed} / {testSummary.total} passed
                </span>
                {testSummary.failed > 0 && (
                  <span className="text-danger">{testSummary.failed} failed</span>
                )}
              </div>
              <div className="max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {testSummary.results.map((r) => (
                  <div key={r.id} className="flex items-start gap-2.5 px-3 py-2.5 text-xs">
                    {r.passed ? (
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-safe" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ink">
                        <span className="text-ink-subtle">{r.category} · </span>
                        {r.name}
                      </p>
                      <p className="font-mono text-[11px] text-ink-muted">{r.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* MCP Config Snippet & Tool Catalog */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-surface p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-ink">Connect Claude &amp; Cursor</h2>
            <button
              type="button"
              onClick={() => copyText('snippet', cursorSnippet)}
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink hover:border-accent"
            >
              {copiedKey === 'snippet' ? <Check className="h-3.5 w-3.5 text-safe" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'snippet' ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <div className="mt-2 rounded-xl border border-line bg-paper/60 p-3 text-xs leading-relaxed text-ink-muted">
            <p className="font-semibold text-ink">Claude Custom Connector (recommended)</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4">
              <li>Publish the app so Claude can reach it without a browser sign-in.</li>
              <li>Open <strong>Customize → Connectors → Add → Add custom connector</strong>.</li>
              <li>
                Add the URL ending in <span className="font-mono text-ink">/mcp</span>:{' '}
                <span className="font-mono text-ink">{mcpUrl}</span>.
              </li>
              <li>
                Choose <strong>API key</strong> as the sign-in method, and set{' '}
                <strong>Send as: <span className="font-mono text-ink">Authorization: Bearer</span></strong>.
              </li>
              <li>
                Paste <strong>only the token</strong> (do not include the word{' '}
                <span className="font-mono text-ink">Bearer</span>).
              </li>
              <li>Keep <span className="font-mono text-ink">place_order</span> set to ask for approval.</li>
            </ol>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-ink p-4 font-mono text-xs text-paper">
            {cursorSnippet}
          </pre>
          <p className="mt-3 text-xs text-ink-muted">
            MCP Inspector: <span className="font-mono text-ink">npx @modelcontextprotocol/inspector</span>{' '}
            (Streamable HTTP, URL <span className="font-mono">{mcpUrl}</span>, Bearer header).
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-ink">Eval Suite Summary</h2>
            {evalData?.available && evalData.results?.mode && (
              <span className="rounded-md border border-line bg-paper/80 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                mode: {evalData.results.mode}
              </span>
            )}
          </div>
          {evalData?.available && evalData.results ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-paper/60 p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-subtle">Success Rate</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-safe">
                  {evalData.results.success_rate_pct}%
                </p>
              </div>
              <div className="rounded-xl border border-line bg-paper/60 p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-subtle">Violations</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                  {evalData.results.constraint_violations}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-paper/60 p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-subtle">Avg Tools</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                  {evalData.results.avg_tool_calls}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-paper/60 p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-subtle">Avg Latency</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                  {evalData.results.avg_latency_ms}ms
                </p>
              </div>
              <div className="rounded-xl border border-line bg-paper/60 p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-subtle">Intents Run</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                  {evalData.results.total_intents}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-paper/60 p-3">
                <p className="text-[11px] uppercase tracking-wider text-ink-subtle">Est. Cost</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
                  ${evalData.results.total_estimated_cost_usd.toFixed(4)}
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-dashed border-line bg-paper/50 p-5 text-xs text-ink-muted">
              No saved <span className="font-mono">eval-results.json</span> yet. Run{' '}
              <span className="font-mono text-ink">npm run eval</span> to measure task success,
              constraint violations, latency, and cost across 25+ sample intents.
            </div>
          )}
        </section>
      </div>

      {/* Registered MCP Tool Catalog */}
      <section className="rounded-2xl border border-line bg-surface p-6">
        <h2 className="text-lg font-semibold text-ink">Registered MCP Tools ({tools.length})</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {tools.map((t) => (
            <div key={t.name} className="rounded-xl border border-line bg-paper/40 p-4">
              <p className="font-mono text-xs font-semibold text-accent">{t.name}</p>
              <p className="mt-0.5 text-sm font-medium text-ink">{t.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">{t.description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
