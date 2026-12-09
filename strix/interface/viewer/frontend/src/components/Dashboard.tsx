import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Brain,
  CircleDot,
  Clock3,
  Crosshair,
  Gauge,
  Layers3,
  Radar,
  Radio,
  Save,
  ShieldAlert,
  Target,
  TerminalSquare,
  TrendingUp,
  Zap,
} from "lucide-react";
import { fetchMemory, saveMemory, type LoadedRun, type TranscriptEvent } from "@/data/serverSource";
import type { Vulnerability } from "@/types/issues";
import { severityCounts } from "@/lib/local-run-parser";
import { runTitle } from "@/lib/target-utils";
import {
  compactDuration,
  deriveDashboardMetrics,
  relativeTime,
  shortTarget,
  type ToolStat,
} from "@/lib/dashboard";
import { cn } from "@/lib/utils";

const SEVERITY_STYLE: Record<string, { bar: string; text: string; ring: string }> = {
  critical: { bar: "bg-red-500", text: "text-red-400", ring: "stroke-red-500" },
  high: { bar: "bg-orange-500", text: "text-orange-400", ring: "stroke-orange-500" },
  medium: { bar: "bg-amber-400", text: "text-amber-300", ring: "stroke-amber-400" },
  low: { bar: "bg-blue-400", text: "text-blue-300", ring: "stroke-blue-400" },
};

const STATUS_STYLE: Record<string, string> = {
  running: "text-red-400 border-red-500/30 bg-red-500/10",
  waiting: "text-amber-300 border-amber-400/30 bg-amber-400/10",
  completed: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
  stopped: "text-zinc-300 border-zinc-600/40 bg-zinc-600/10",
  failed: "text-red-400 border-red-500/30 bg-red-500/10",
  crashed: "text-red-400 border-red-500/30 bg-red-500/10",
};

function Panel({
  title,
  subtitle,
  icon,
  right,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "relative min-w-0 overflow-hidden rounded-xl border border-[#242424] bg-[linear-gradient(160deg,rgba(255,255,255,0.035),rgba(255,255,255,0.01))]",
        className
      )}
    >
      <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-red-500/5 blur-2xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-3 border-b border-[#1e1e1e] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {icon && <span className="text-red-400">{icon}</span>}
          <div className="min-w-0">
            <h2 className="truncate text-[13px] font-semibold uppercase tracking-[0.14em] text-white">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 truncate text-[11px] text-[#777]">{subtitle}</p>}
          </div>
        </div>
        {right}
      </div>
      <div className="relative p-4">{children}</div>
    </section>
  );
}

function Metric({
  label,
  value,
  hint,
  icon,
  tone = "red",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: React.ReactNode;
  tone?: "red" | "amber" | "blue" | "green" | "zinc";
}) {
  const tones = {
    red: "text-red-400 bg-red-500/10 border-red-500/20",
    amber: "text-amber-300 bg-amber-400/10 border-amber-400/20",
    blue: "text-blue-300 bg-blue-500/10 border-blue-500/20",
    green: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    zinc: "text-zinc-300 bg-zinc-500/10 border-zinc-500/20",
  };
  return (
    <div className="animate-card-in min-w-0 rounded-xl border border-[#242424] bg-[rgba(255,255,255,0.025)] px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-[#777]">
          {label}
        </span>
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg border", tones[tone])}>
          {icon}
        </span>
      </div>
      <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-white">{value}</div>
      {hint && <div className="mt-0.5 truncate text-[11px] text-[#666]">{hint}</div>}
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const width = 460;
  const height = 120;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map((v, i) => `${i * step},${height - (v / max) * (height - 12) - 6}`);
  const line = points.join(" ");
  const area = `0,${height} ${line} ${width},${height}`;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-[120px] w-full" preserveAspectRatio="none">
      <defs>
        <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ef4444" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((p) => (
        <line key={p} x1="0" x2={width} y1={height * p} y2={height * p} stroke="#1f1f1f" strokeWidth="1" />
      ))}
      {values.length > 1 && (
        <>
          <polygon points={area} fill="url(#spark-fill)" />
          <polyline points={line} fill="none" stroke="#f87171" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </>
      )}
    </svg>
  );
}

function RiskGauge({ score }: { score: number }) {
  const max = 100;
  const value = Math.min(max, Math.max(0, score));
  const radius = 54;
  const circumference = Math.PI * radius;
  const dash = (value / max) * circumference;
  return (
    <div className="relative mx-auto h-[112px] w-[152px]">
      <svg viewBox="0 0 152 112" className="h-full w-full">
        <path d="M 22 96 A 54 54 0 0 1 130 96" fill="none" stroke="#242424" strokeWidth="10" strokeLinecap="round" />
        <path
          d="M 22 96 A 54 54 0 0 1 130 96"
          fill="none"
          stroke="url(#risk-gradient)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
        />
        <defs>
          <linearGradient id="risk-gradient" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#f87171" />
            <stop offset="100%" stopColor="#dc2626" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="font-mono text-2xl font-semibold text-white">{value.toFixed(0)}</div>
        <div className="text-[10px] uppercase tracking-widest text-[#666]">Risk index</div>
      </div>
    </div>
  );
}

function SeverityDistribution({ counts }: { counts: Record<string, number> }) {
  const total = Object.values(counts).reduce((n, v) => n + v, 0);
  const order = ["critical", "high", "medium", "low"] as const;
  return (
    <div className="space-y-2.5">
      {order.map((sev) => {
        const count = counts[sev] ?? 0;
        const pct = total ? Math.round((count / total) * 100) : 0;
        return (
          <div key={sev}>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className={cn("capitalize", SEVERITY_STYLE[sev].text)}>{sev}</span>
              <span className="font-mono text-[#888]">
                {count} <span className="text-[#555]">· {pct}%</span>
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[#1a1a1a]">
              <div className={cn("h-full rounded-full transition-all duration-500", SEVERITY_STYLE[sev].bar)} style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ToolRanking({ tools }: { tools: ToolStat[] }) {
  if (tools.length === 0) {
    return <p className="py-6 text-center text-xs text-[#666]">No tool calls recorded yet.</p>;
  }
  const max = Math.max(...tools.map((t) => t.calls), 1);
  return (
    <div className="space-y-2">
      {tools.map((tool) => (
        <div key={tool.name} className="group">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="min-w-0 flex-1 truncate font-mono text-[#bbb]">{tool.name}</span>
            {tool.running > 0 && <span className="animate-pulse text-[10px] text-red-400">LIVE</span>}
            {tool.failed > 0 && <span className="text-[10px] text-orange-400">{tool.failed} err</span>}
            <span className="font-mono text-white">{tool.calls}</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#161616]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-red-700 to-red-400 transition-all duration-500"
              style={{ width: `${(tool.calls / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function AgentRoster({ run }: { run: LoadedRun }) {
  const agents = run.transcript.agents;
  if (agents.length === 0) {
    return <p className="py-6 text-center text-xs text-[#666]">No agents spawned yet.</p>;
  }
  return (
    <div className="scrollbar-thin max-h-[280px] space-y-1.5 overflow-y-auto pr-1">
      {agents.map((agent) => (
        <div key={agent.id} className="flex items-center gap-2 rounded-lg border border-[#1e1e1e] bg-black/30 px-2.5 py-2">
          <span
            className={cn(
              "h-1.5 w-1.5 flex-shrink-0 rounded-full",
              agent.status === "running"
                ? "animate-pulse bg-red-400"
                : agent.status === "completed"
                  ? "bg-emerald-400"
                  : agent.status === "failed" || agent.status === "crashed"
                    ? "bg-red-500"
                    : "bg-amber-300"
            )}
          />
          <span className="min-w-0 flex-1 truncate text-[12px] text-[#ddd]">{agent.name}</span>
          <span className={cn("rounded border px-1.5 py-0.5 text-[9px] capitalize", STATUS_STYLE[agent.status] ?? STATUS_STYLE.stopped)}>
            {agent.status}
          </span>
        </div>
      ))}
    </div>
  );
}

function RecentActivity({ events }: { events: TranscriptEvent[] }) {
  const [filter, setFilter] = useState<"all" | "tool" | "chat">("all");
  const items = useMemo(
    () =>
      [...events]
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .filter((e) => filter === "all" || e.type === filter)
        .slice(0, 14),
    [events, filter]
  );
  return (
    <div>
      <div className="mb-3 flex gap-1.5">
        {(["all", "tool", "chat"] as const).map((value) => (
          <button
            key={value}
            onClick={() => setFilter(value)}
            className={cn(
              "rounded-md border px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors",
              filter === value
                ? "border-red-500/30 bg-red-500/10 text-red-300"
                : "border-[#242424] text-[#777] hover:text-white"
            )}
          >
            {value}
          </button>
        ))}
      </div>
      <div className="scrollbar-thin max-h-[300px] space-y-1 overflow-y-auto pr-1 font-mono text-[11px]">
        {items.length === 0 && <p className="py-6 text-center text-[#666]">Waiting for activity…</p>}
        {items.map((event, index) => {
          const toolName = typeof event.data?.tool_name === "string" ? event.data.tool_name : null;
          const status = typeof event.data?.status === "string" ? event.data.status : null;
          return (
            <div
              key={event.id || index}
              className="flex items-center gap-2 rounded border border-transparent px-2 py-1.5 hover:border-[#222] hover:bg-white/[0.02]"
            >
              <span className={cn("flex-shrink-0", event.type === "tool" ? "text-red-400" : "text-blue-300")}>
                {event.type === "tool" ? <TerminalSquare className="h-3 w-3" /> : <CircleDot className="h-3 w-3" />}
              </span>
              <span className="min-w-0 flex-1 truncate text-[#bbb]">
                {event.type === "tool" ? toolName ?? "tool" : "agent message"}
              </span>
              {status && <span className="flex-shrink-0 text-[10px] text-[#666]">{status}</span>}
              <span className="flex-shrink-0 text-[10px] text-[#555]">{relativeTime(event.timestamp)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FindingsWatchlist({ vulnerabilities }: { vulnerabilities: Vulnerability[] }) {
  const sorted = [...vulnerabilities]
    .sort((a, b) => {
      const order = ["critical", "high", "medium", "low"];
      return order.indexOf(a.severity) - order.indexOf(b.severity);
    })
    .slice(0, 8);
  if (sorted.length === 0) {
    return <p className="py-6 text-center text-xs text-[#666]">No findings recorded yet.</p>;
  }
  return (
    <div className="space-y-1.5">
      {sorted.map((vuln) => (
        <div key={vuln.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-[#1e1e1e] bg-black/30 px-2.5 py-2">
          <span className={cn("h-2 w-2 flex-shrink-0 rounded-full", SEVERITY_STYLE[vuln.severity].bar)} />
          <span className="min-w-0 flex-1 truncate text-[12px] text-[#ddd]">{vuln.title}</span>
          <span className={cn("text-[10px] font-semibold capitalize", SEVERITY_STYLE[vuln.severity].text)}>
            {vuln.severity}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Per-run operator notes persisted server-side (see /api/memory), so they
 *  survive dashboard restarts and browser changes. */
function DashboardMemoryPanel({ runKey }: { runKey: string }) {
  const [text, setText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    let cancelled = false;
    setText("");
    setSavedText("");
    setUpdatedAt(null);
    setStatus("idle");
    fetchMemory()
      .then((mem) => {
        if (cancelled) return;
        const note = mem.notes[runKey];
        setText(note?.text ?? "");
        setSavedText(note?.text ?? "");
        setUpdatedAt(note?.updated_at ?? null);
      })
      .catch(() => {
        /* memory load is best-effort */
      });
    return () => {
      cancelled = true;
    };
  }, [runKey]);

  const dirty = text !== savedText;

  const save = async () => {
    setStatus("saving");
    const saved = await saveMemory({ notes: { [runKey]: text } });
    if (saved) {
      setSavedText(text);
      setUpdatedAt(saved.notes[runKey]?.updated_at ?? null);
      setStatus("saved");
    } else {
      setStatus("error");
    }
  };

  return (
    <Panel
      title="Persistent memory"
      subtitle="per-run notes saved on this machine — they survive restarts"
      icon={<Brain className="h-4 w-4" />}
      right={
        <span className="font-mono text-[11px] text-[#666]">
          {updatedAt ? `saved ${new Date(updatedAt).toLocaleString()}` : "not saved yet"}
        </span>
      }
    >
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setStatus("idle");
        }}
        rows={5}
        placeholder="Write findings notes, follow-ups, or context for this run. Saved locally, never uploaded."
        className="w-full resize-y rounded-lg border border-[#2a2a2a] bg-black px-3 py-2.5 text-sm text-white outline-none transition-colors focus:border-white/50 focus:ring-2 focus:ring-white/10"
      />
      <div className="mt-3 flex items-center gap-3">
        <button
          onClick={() => void save()}
          disabled={!dirty || status === "saving"}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          {status === "saving" ? "Saving…" : "Save memory"}
        </button>
        <span className="text-[11px] text-[#666]">
          {status === "error"
            ? "Could not save. Try again."
            : status === "saved" && !dirty
              ? "Saved to this machine."
              : dirty
                ? "Unsaved changes."
                : ""}
        </span>
        <span className="ml-auto font-mono text-[11px] text-[#555]">{text.length} chars</span>
      </div>
    </Panel>
  );
}

export default function Dashboard({ run, activeRun }: { run: LoadedRun; activeRun?: string | null }) {
  const metrics = useMemo(() => deriveDashboardMetrics(run), [run]);
  const counts = useMemo(() => severityCounts(run.vulnerabilities), [run.vulnerabilities]);
  const activity = metrics.timeline.map((b) => b.toolCalls + b.messages);
  const target = run.summary.targets[0] ?? null;
  const title = runTitle(target, run.summary.runName ?? run.summary.runId ?? "Pentest");
  const llmUsage = run.raw.llm_usage as { cost?: unknown; total_tokens?: unknown } | undefined;
  const usageCost = typeof llmUsage?.cost === "number" ? llmUsage.cost : null;
  const totalTokens =
    typeof llmUsage?.total_tokens === "number" ? llmUsage.total_tokens : null;
  const status = run.finished ? "COMPLETE" : "LIVE OPERATION";
  const memoryRunKey = activeRun ?? run.summary.runName ?? run.summary.runId ?? "current";

  return (
    <div className="animate-page-in space-y-5">
      {/* Mission header */}
      <div className="animate-card-in relative overflow-hidden rounded-xl border border-red-500/20 bg-[radial-gradient(circle_at_top_left,rgba(239,68,68,0.14),transparent_55%),linear-gradient(160deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01))] p-5">
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full border border-red-500/10" />
        <div className="pointer-events-none absolute -right-4 -top-8 h-32 w-32 rounded-full border border-red-500/10" />
        <div className="relative flex flex-wrap items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10">
            <Radar className="h-5 w-5 text-red-400" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-red-400">ARCX Command Center</p>
            <h1 className="mt-0.5 truncate text-xl font-semibold text-white">{title}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#888]">
              <span className="font-mono">{shortTarget(target)}</span>
              <span className="text-[#333]">·</span>
              <span>{run.summary.scanMode ?? "scan"}</span>
              <span className="text-[#333]">·</span>
              <span>{compactDuration(metrics.elapsedSeconds)} elapsed</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-bold tracking-[0.16em]",
              run.finished
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-red-500/30 bg-red-500/10 text-red-300"
            )}>
              {run.finished ? <ShieldAlert className="h-3 w-3" /> : <Radio className="h-3 w-3 animate-pulse" />}
              {status}
            </span>
          </div>
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Metric label="Findings" value={run.vulnerabilities.length} hint="validated issues" icon={<AlertTriangle className="h-3.5 w-3.5" />} />
        <Metric label="Critical" value={counts.critical} hint="immediate action" icon={<ShieldAlert className="h-3.5 w-3.5" />} tone="red" />
        <Metric label="Agents" value={run.transcript.agents.length} hint={`${metrics.activeAgents} active`} icon={<Bot className="h-3.5 w-3.5" />} tone="blue" />
        <Metric label="Tool calls" value={metrics.toolCalls} hint={`${metrics.runningTools} running`} icon={<TerminalSquare className="h-3.5 w-3.5" />} tone="amber" />
        <Metric label="Messages" value={metrics.messages} hint="agent chatter" icon={<Activity className="h-3.5 w-3.5" />} tone="zinc" />
        <Metric
          label="Model cost"
          value={usageCost !== null ? `$${usageCost.toFixed(2)}` : "—"}
          hint={totalTokens !== null ? `${totalTokens.toLocaleString()} tokens` : "usage"}
          icon={<Gauge className="h-3.5 w-3.5" />}
          tone="green"
        />
      </div>

      {/* Core grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <div className="space-y-4">
          <Panel
            title="Operations pulse"
            subtitle="tool + message volume over 30s windows"
            icon={<Activity className="h-4 w-4" />}
            right={<span className="font-mono text-[11px] text-[#666]">{metrics.timeline.length} windows</span>}
          >
            <Sparkline values={activity} />
            <div className="mt-2 flex justify-between text-[10px] uppercase tracking-wider text-[#555]">
              <span>{metrics.timeline[0]?.label ?? "—"}</span>
              <span>{metrics.timeline.at(-1)?.label ?? "—"}</span>
            </div>
          </Panel>

          <Panel
            title="Tool chain"
            subtitle="most-used capabilities in this operation"
            icon={<Zap className="h-4 w-4" />}
          >
            <ToolRanking tools={metrics.topTools} />
          </Panel>

          <Panel
            title="Live activity"
            subtitle="latest transcript events"
            icon={<Radio className="h-4 w-4" />}
            right={<span className="text-[10px] text-[#666]">auto-refresh 500ms</span>}
          >
            <RecentActivity events={run.transcript.events} />
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="Risk posture" subtitle="weighted severity index" icon={<Gauge className="h-4 w-4" />}>
            <RiskGauge score={metrics.riskScore} />
            <div className="mt-4 border-t border-[#1e1e1e] pt-4">
              <SeverityDistribution counts={counts} />
            </div>
          </Panel>

          <Panel title="Agent swarm" subtitle={`${run.transcript.agents.length} nodes deployed`} icon={<Bot className="h-4 w-4" />}>
            <AgentRoster run={run} />
          </Panel>

          <Panel title="Findings watchlist" subtitle="prioritized triage queue" icon={<Crosshair className="h-4 w-4" />}>
            <FindingsWatchlist vulnerabilities={run.vulnerabilities} />
          </Panel>

          <Panel title="Mission telemetry" subtitle="scope and timing" icon={<Layers3 className="h-4 w-4" />}>
            <dl className="space-y-2 text-[11px]">
              <div className="flex justify-between gap-2">
                <dt className="text-[#666]">Start</dt>
                <dd className="truncate font-mono text-[#bbb]">{metrics.firstEventAt ? new Date(metrics.firstEventAt).toLocaleTimeString() : "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#666]">Last event</dt>
                <dd className="truncate font-mono text-[#bbb]">{metrics.lastEventAt ? new Date(metrics.lastEventAt).toLocaleTimeString() : "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#666]">Duration</dt>
                <dd className="font-mono text-[#bbb]">{compactDuration(metrics.elapsedSeconds)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#666]">Mode</dt>
                <dd className="capitalize text-[#bbb]">{run.summary.scanMode ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#666]">Targets</dt>
                <dd className="font-mono text-[#bbb]">{run.summary.targets.length}</dd>
              </div>
            </dl>
            {run.summary.targets.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#1e1e1e] pt-3">
                {run.summary.targets.map((t) => (
                  <span key={t} className="max-w-full truncate rounded border border-[#242424] bg-black/40 px-2 py-1 font-mono text-[10px] text-[#999]">
                    <Target className="mr-1 inline h-2.5 w-2.5" />
                    {shortTarget(t)}
                  </span>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      <div className="animate-card-in">
        <DashboardMemoryPanel runKey={memoryRunKey} />
      </div>

      <div className="animate-card-in flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1e1e1e] bg-[rgba(255,255,255,0.02)] px-4 py-3 text-[10px] uppercase tracking-wider text-[#555]">
        <span className="flex items-center gap-2">
          <Clock3 className="h-3 w-3" /> Local-only telemetry · rendered from this run's files
        </span>
        <span className="flex items-center gap-2">
          <TrendingUp className="h-3 w-3 text-red-400" /> ARCX / Local viewer
        </span>
      </div>
    </div>
  );
}
