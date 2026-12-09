import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  ChevronRight,
  Clock3,
  Gauge,
  Globe,
  MessagesSquare,
  Play,
  Radar,
  Radio,
  Search,
  ShieldAlert,
  TerminalSquare,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  fetchAll,
  fetchRuns,
  type LoadedRun,
  type RunListEntry,
  type RunsPayload,
} from "@/data/serverSource";
import { severityCounts } from "@/lib/local-run-parser";
import { runTitle } from "@/lib/target-utils";
import {
  compactDuration,
  deriveDashboardMetrics,
  relativeTime,
  shortTarget,
} from "@/lib/dashboard";
import { cn } from "@/lib/utils";

const SEV_KEYS = ["critical", "high", "medium", "low"] as const;
type SevKey = (typeof SEV_KEYS)[number];

const SEV_BAR: Record<SevKey, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-amber-400",
  low: "bg-blue-400",
};
const SEV_TEXT: Record<SevKey, string> = {
  critical: "text-red-400",
  high: "text-orange-400",
  medium: "text-amber-300",
  low: "text-blue-300",
};
const SEV_STROKE: Record<SevKey, string> = {
  critical: "#ef4444",
  high: "#f97316",
  medium: "#fbbf24",
  low: "#60a5fa",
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

function SeverityStack({ counts }: { counts: Record<SevKey, number> }) {
  const total = SEV_KEYS.reduce((n, k) => n + (counts[k] ?? 0), 0);
  if (total === 0) return <p className="text-xs text-[#666]">No findings</p>;
  return (
    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#1a1a1a]">
      {SEV_KEYS.map((k) =>
        counts[k] > 0 ? (
          <div
            key={k}
            className={SEV_BAR[k]}
            style={{ width: `${(counts[k] / total) * 100}%` }}
            title={`${k}: ${counts[k]}`}
          />
        ) : null
      )}
    </div>
  );
}

function SeverityDonut({ counts }: { counts: Record<SevKey, number> }) {
  const total = SEV_KEYS.reduce((n, k) => n + (counts[k] ?? 0), 0);
  const r = 42;
  const circumference = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex items-center gap-5">
      <div className="relative h-[112px] w-[112px] flex-shrink-0">
        <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90">
          <circle cx="56" cy="56" r={r} fill="none" stroke="#1e1e1e" strokeWidth="13" />
          {total > 0 &&
            SEV_KEYS.map((k) => {
              const frac = (counts[k] ?? 0) / total;
              const dash = frac * circumference;
              const el = (
                <circle
                  key={k}
                  cx="56"
                  cy="56"
                  r={r}
                  fill="none"
                  stroke={SEV_STROKE[k]}
                  strokeWidth="13"
                  strokeDasharray={`${Math.max(0, dash - 2)} ${circumference}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += dash;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-2xl font-semibold text-white">{total}</span>
          <span className="text-[9px] uppercase tracking-widest text-[#666]">findings</span>
        </div>
      </div>
      <ul className="space-y-1.5 text-xs">
        {SEV_KEYS.map((k) => (
          <li key={k} className="flex items-center gap-2">
            <span className={cn("h-2 w-2 rounded-full", SEV_BAR[k])} />
            <span className={cn("capitalize", SEV_TEXT[k])}>{k}</span>
            <span className="font-mono text-white">{counts[k] ?? 0}</span>
            <span className="text-[#555]">
              {total ? `${Math.round(((counts[k] ?? 0) / total) * 100)}%` : "—"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function fmtTokens(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return `${Math.round(n)}`;
}

function fmtCost(n: number | null | undefined): string {
  return n == null ? "—" : `$${n.toFixed(2)}`;
}

function parseTime(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

function totalFindings(run: RunListEntry): number {
  return SEV_KEYS.reduce((n, k) => n + (run.severity_counts?.[k] ?? 0), 0);
}

type Filter = "all" | "live" | "finished" | "findings";

export default function GlobalDashboard({
  initialRuns,
  activeRun,
  onSelectRun,
  onOpenLiveChat,
}: {
  initialRuns: RunsPayload | null;
  activeRun: string | null;
  onSelectRun: (name: string) => void;
  onOpenLiveChat: () => void;
}) {
  const [runs, setRuns] = useState<RunListEntry[]>(initialRuns?.runs ?? []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [liveRun, setLiveRun] = useState<LoadedRun | null>(null);

  // Poll the run list so new/changed runs (and liveness) appear without a reload.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const payload = await fetchRuns();
        if (!cancelled) setRuns(payload.runs);
      } catch {
        /* global poll is best-effort */
      }
    };
    void load();
    const id = setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const liveEntry = runs.find((r) => r.live) ?? null;
  const liveName = liveEntry?.name ?? null;

  // Poll the live run's full detail so its agents/activity/findings stream in.
  useEffect(() => {
    if (!liveName) {
      setLiveRun(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const full = await fetchAll(liveName);
        if (!cancelled) setLiveRun(full);
      } catch {
        /* live detail poll is best-effort */
      }
    };
    void load();
    const id = setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [liveName]);

  const stats = useMemo(() => {
    const sev: Record<SevKey, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    let tokens = 0;
    let cost = 0;
    let requests = 0;
    let durationSum = 0;
    let durationCount = 0;
    for (const run of runs) {
      for (const k of SEV_KEYS) sev[k] += run.severity_counts?.[k] ?? 0;
      tokens += run.total_tokens ?? 0;
      cost += run.cost ?? 0;
      requests += run.requests ?? 0;
      if (run.duration_seconds != null) {
        durationSum += run.duration_seconds;
        durationCount += 1;
      }
    }
    return {
      sev,
      findings: SEV_KEYS.reduce((n, k) => n + sev[k], 0),
      critHigh: sev.critical + sev.high,
      live: runs.filter((r) => r.live).length,
      completed: runs.filter((r) => r.status === "completed").length,
      tokens,
      cost,
      requests,
      avgDuration: durationCount ? Math.round(durationSum / durationCount) : null,
    };
  }, [runs]);

  const byDay = useMemo(() => {
    const days: { label: string; count: number; findings: number }[] = [];
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i--) {
      const day = new Date(now.getTime() - i * 86_400_000);
      days.push({
        label: day.toLocaleDateString([], { month: "short", day: "numeric" }),
        count: 0,
        findings: 0,
      });
    }
    for (const run of runs) {
      const t = parseTime(run.start_time ?? run.end_time);
      if (!t) continue;
      const d = new Date(t);
      d.setHours(0, 0, 0, 0);
      const idx = days.findIndex(
        (b) =>
          new Date(now.getTime() - (13 - days.indexOf(b)) * 86_400_000).getTime() === d.getTime()
      );
      if (idx >= 0) {
        days[idx].count += 1;
        days[idx].findings += totalFindings(run);
      }
    }
    return days;
  }, [runs]);

  const breakdown = (key: (r: RunListEntry) => string) => {
    const map = new Map<string, number>();
    for (const run of runs) map.set(key(run), (map.get(key(run)) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };
  const byMode = useMemo(() => breakdown((r) => r.scan_mode ?? "unknown"), [runs]);
  const byStatus = useMemo(() => breakdown((r) => r.status ?? "unknown"), [runs]);
  const topRuns = useMemo(
    () => [...runs].sort((a, b) => totalFindings(b) - totalFindings(a)).slice(0, 8),
    [runs]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return runs.filter((run) => {
      if (filter === "live" && !run.live) return false;
      if (filter === "finished" && run.live) return false;
      if (filter === "findings" && totalFindings(run) === 0) return false;
      if (!q) return true;
      return (
        run.name.toLowerCase().includes(q) ||
        (run.target ?? "").toLowerCase().includes(q) ||
        (run.status ?? "").toLowerCase().includes(q) ||
        (run.scan_mode ?? "").toLowerCase().includes(q)
      );
    });
  }, [runs, query, filter]);

  const latest = runs[0] ?? null;
  const liveMetrics = useMemo(
    () => (liveRun ? deriveDashboardMetrics(liveRun) : null),
    [liveRun]
  );
  const liveEvents = useMemo(() => {
    if (!liveRun) return [];
    return [...liveRun.transcript.events]
      .sort((a, b) => parseTime(b.timestamp) - parseTime(a.timestamp))
      .slice(0, 8);
  }, [liveRun]);
  const liveSev = useMemo(
    () => (liveRun ? severityCounts(liveRun.vulnerabilities) : null),
    [liveRun]
  );
  const dayMax = Math.max(1, ...byDay.map((d) => d.count));

  return (
    <div className="animate-page-in space-y-5">
      {/* Header */}
      <div className="animate-card-in relative overflow-hidden rounded-xl border border-red-500/20 bg-[radial-gradient(circle_at_top_left,rgba(239,68,68,0.14),transparent_55%),linear-gradient(160deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01))] p-5">
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full border border-red-500/10" />
        <div className="relative flex flex-wrap items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10">
            <Globe className="h-5 w-5 text-red-400" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-red-400">
              ARCX Global Dashboard
            </p>
            <h1 className="mt-0.5 truncate text-xl font-semibold text-white">
              All runs on this machine
            </h1>
            <p className="mt-1 text-[11px] text-[#888]">
              Live operations, trends, and findings across every pentest — auto-refreshing.
            </p>
          </div>
          {stats.live > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-red-300">
              <Radio className="h-3 w-3 animate-pulse" />
              {stats.live} LIVE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2a2a2a] px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-[#888]">
              NO LIVE TEST
            </span>
          )}
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Metric label="Total runs" value={runs.length} hint={`${stats.completed} completed`} icon={<Radar className="h-3.5 w-3.5" />} />
        <Metric label="Live now" value={stats.live} hint={liveEntry ? liveEntry.name : "no test running"} icon={<Radio className="h-3.5 w-3.5" />} tone={stats.live ? "red" : "zinc"} />
        <Metric label="Findings" value={stats.findings} hint={`${stats.critHigh} critical + high`} icon={<AlertTriangle className="h-3.5 w-3.5" />} tone="amber" />
        <Metric label="Model tokens" value={fmtTokens(stats.tokens)} hint={`${fmtTokens(stats.requests)} requests`} icon={<Zap className="h-3.5 w-3.5" />} tone="blue" />
        <Metric label="Model cost" value={fmtCost(stats.cost)} hint="across all runs" icon={<Gauge className="h-3.5 w-3.5" />} tone="green" />
        <Metric label="Avg duration" value={compactDuration(stats.avgDuration)} hint="per finished run" icon={<Clock3 className="h-3.5 w-3.5" />} tone="zinc" />
      </div>

      {/* Live operations */}
      <Panel
        title="Live operations"
        subtitle={liveEntry ? `watching ${liveEntry.name} in real time` : "the currently running test, visualized live"}
        icon={<Activity className="h-4 w-4" />}
        right={
          <div className="flex items-center gap-2">
            <button
              onClick={onOpenLiveChat}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/20"
            >
              <MessagesSquare className="h-3.5 w-3.5" aria-hidden="true" />
              Live agent chat
            </button>
            {liveEntry && (
              <button
                onClick={() => onSelectRun(liveEntry.name)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black transition-opacity hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Command Center
              </button>
            )}
          </div>
        }
      >
        {liveEntry && liveRun && liveMetrics && liveSev ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#888]">
                <span className="font-mono text-white">{liveName}</span>
                <span className="capitalize">{liveEntry.scan_mode ?? "scan"}</span>
                <span>{shortTarget(liveEntry.target)}</span>
                <span className="inline-flex items-center gap-1.5 text-red-300">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
                  </span>
                  LIVE · {compactDuration(liveMetrics.elapsedSeconds)} elapsed
                </span>
              </div>
              {/* Activity bars: tool + message volume per 30s window, live. */}
              <div>
                <div className="flex h-24 items-end gap-1">
                  {liveMetrics.timeline.length === 0 && (
                    <p className="text-xs text-[#666]">Waiting for the first agent events…</p>
                  )}
                  {liveMetrics.timeline.map((b, i) => {
                    const v = b.toolCalls + b.messages;
                    const max = Math.max(1, ...liveMetrics.timeline.map((x) => x.toolCalls + x.messages));
                    return (
                      <div
                        key={`${b.time}-${i}`}
                        className="min-w-1 flex-1 rounded-t bg-gradient-to-t from-red-700 to-red-400"
                        style={{ height: `${Math.max(4, (v / max) * 100)}%` }}
                        title={`${b.label} · ${v} events`}
                      />
                    );
                  })}
                </div>
                <div className="mt-1 flex justify-between text-[10px] uppercase tracking-wider text-[#555]">
                  <span>{liveMetrics.timeline[0]?.label ?? "—"}</span>
                  <span>activity / 30s</span>
                  <span>{liveMetrics.timeline.at(-1)?.label ?? "—"}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                <div className="rounded-lg border border-[#1e1e1e] bg-black/30 px-2.5 py-2">
                  <span className="text-[#666]">Agents active</span>
                  <div className="font-mono text-base text-white">{liveMetrics.activeAgents}</div>
                </div>
                <div className="rounded-lg border border-[#1e1e1e] bg-black/30 px-2.5 py-2">
                  <span className="text-[#666]">Tool calls</span>
                  <div className="font-mono text-base text-white">{liveMetrics.toolCalls}</div>
                </div>
                <div className="rounded-lg border border-[#1e1e1e] bg-black/30 px-2.5 py-2">
                  <span className="text-[#666]">Running tools</span>
                  <div className="font-mono text-base text-white">{liveMetrics.runningTools}</div>
                </div>
                <div className="rounded-lg border border-[#1e1e1e] bg-black/30 px-2.5 py-2">
                  <span className="text-[#666]">Findings so far</span>
                  <div className="font-mono text-base text-white">{liveRun.vulnerabilities.length}</div>
                </div>
              </div>
              <SeverityStack counts={liveSev} />
            </div>
            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#777]">
                  Agents
                </p>
                <div className="space-y-1.5">
                  {liveRun.transcript.agents.length === 0 && (
                    <p className="text-xs text-[#666]">No agents spawned yet.</p>
                  )}
                  {liveRun.transcript.agents.slice(0, 6).map((agent) => (
                    <div
                      key={agent.id}
                      className="flex items-center gap-2 rounded-lg border border-[#1e1e1e] bg-black/30 px-2.5 py-1.5"
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 flex-shrink-0 rounded-full",
                          agent.status === "running"
                            ? "animate-pulse bg-red-400"
                            : agent.status === "completed"
                              ? "bg-emerald-400"
                              : "bg-amber-300"
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-[12px] text-[#ddd]">{agent.name}</span>
                      <span className="text-[10px] capitalize text-[#888]">{agent.status}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#777]">
                  Latest activity
                </p>
                <div className="space-y-1 font-mono text-[11px]">
                  {liveEvents.length === 0 && <p className="text-xs text-[#666]">Waiting for activity…</p>}
                  {liveEvents.map((event, i) => (
                    <div key={event.id || i} className="flex items-center gap-2">
                      <span className={event.type === "tool" ? "text-red-400" : "text-blue-300"}>
                        {event.type === "tool" ? (
                          <TerminalSquare className="h-3 w-3" />
                        ) : (
                          <Bot className="h-3 w-3" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[#bbb]">
                        {event.type === "tool"
                          ? String(event.data?.tool_name ?? "tool")
                          : "agent message"}
                      </span>
                      <span className="text-[#555]">{relativeTime(event.timestamp)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : liveEntry ? (
          <p className="py-4 text-sm text-[#888]">Loading live run {liveEntry.name}…</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3 py-2">
            <p className="text-sm text-[#888]">
              No test is running right now.
              {latest
                ? ` Latest run: ${latest.name} (${latest.status ?? "—"}), ${totalFindings(latest)} findings.`
                : ""}
            </p>
            {latest && (
              <button
                onClick={() => onSelectRun(latest.name)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#333] px-3 py-1.5 text-xs font-medium text-[#ddd] transition-colors hover:border-[#555] hover:text-white"
              >
                Open latest run
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </Panel>

      {/* Trends */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Findings by severity" subtitle="across every run" icon={<ShieldAlert className="h-4 w-4" />}>
          <SeverityDonut counts={stats.sev} />
        </Panel>
        <Panel title="Runs per day" subtitle="last 14 days" icon={<TrendingUp className="h-4 w-4" />}>
          <div className="flex h-28 items-end gap-1.5">
            {byDay.map((d, i) => (
              <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <span className="font-mono text-[10px] text-[#888]">{d.count || ""}</span>
                <div
                  className="w-full rounded-t bg-gradient-to-t from-red-700 to-red-400"
                  style={{ height: `${Math.max(3, (d.count / dayMax) * 72)}px` }}
                  title={`${d.label}: ${d.count} runs, ${d.findings} findings`}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5 text-[9px] text-[#555]">
            {byDay.map((d, i) => (
              <span key={i} className="min-w-0 flex-1 truncate text-center">
                {i % 3 === 0 || i === byDay.length - 1 ? d.label : ""}
              </span>
            ))}
          </div>
        </Panel>
        <Panel title="Breakdown" subtitle="scan modes and statuses" icon={<Gauge className="h-4 w-4" />}>
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#777]">Scan mode</p>
              <div className="flex flex-wrap gap-1.5">
                {byMode.map(([mode, n]) => (
                  <span key={mode} className="inline-flex items-center gap-1.5 rounded-full border border-[#2a2a2a] bg-black/30 px-2.5 py-1 text-[11px] text-[#ddd]">
                    <span className="capitalize">{mode}</span>
                    <span className="font-mono text-[#888]">{n}</span>
                  </span>
                ))}
                {byMode.length === 0 && <span className="text-xs text-[#666]">No runs yet</span>}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#777]">Status</p>
              <div className="space-y-1.5">
                {byStatus.map(([status, n]) => (
                  <div key={status} className="flex items-center gap-2 text-[11px]">
                    <span className="w-20 flex-shrink-0 truncate capitalize text-[#bbb]">{status}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1a1a1a]">
                      <div
                        className={status === "running" ? "h-full bg-red-500" : "h-full bg-zinc-500"}
                        style={{ width: `${runs.length ? (n / runs.length) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="font-mono text-[#888]">{n}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      </div>

      {/* Heaviest runs */}
      <Panel title="Findings leaderboard" subtitle="runs ranked by total findings" icon={<AlertTriangle className="h-4 w-4" />}>
        {topRuns.length === 0 && <p className="text-sm text-[#888]">No runs on this machine yet.</p>}
        <div className="space-y-2.5">
          {topRuns.map((run) => (
            <button
              key={run.name}
              onClick={() => onSelectRun(run.name)}
              className="block w-full cursor-pointer text-left"
            >
              <div className="mb-1 flex items-center gap-2 text-[11px]">
                <span className="min-w-0 flex-1 truncate font-medium text-white">
                  {runTitle(run.target, run.name)}
                </span>
                {run.live && (
                  <span className="rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-[9px] font-bold text-red-300">
                    LIVE
                  </span>
                )}
                <span className="font-mono text-[#888]">{totalFindings(run)} findings</span>
              </div>
              <SeverityStack counts={run.severity_counts} />
            </button>
          ))}
        </div>
      </Panel>

      {/* Explorer */}
      <Panel
        title="Run explorer"
        subtitle={`${filtered.length} of ${runs.length} runs · click a run to open its Command Center`}
        icon={<Search className="h-4 w-4" />}
        right={
          <div className="flex items-center gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, target, status…"
              className="w-44 rounded-lg border border-[#2a2a2a] bg-black px-2.5 py-1.5 text-xs text-white outline-none transition-colors focus:border-[#555] sm:w-56"
            />
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap gap-1.5">
          {(
            [
              ["all", "All runs"],
              ["live", "Live"],
              ["finished", "Finished"],
              ["findings", "With findings"],
            ] as [Filter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={cn(
                "cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider transition-colors",
                filter === key
                  ? "border-red-500/40 bg-red-500/10 text-red-300"
                  : "border-[#242424] text-[#777] hover:text-white"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {filtered.length === 0 && (
          <p className="py-6 text-center text-sm text-[#888]">
            No runs match. {runs.length === 0 ? "Start a test from the CLI — it will appear here live." : ""}
          </p>
        )}
        <div className="space-y-1.5">
          {filtered.map((run) => {
            const isActive = run.name === activeRun;
            const total = totalFindings(run);
            return (
              <button
                key={run.name}
                onClick={() => onSelectRun(run.name)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                  isActive
                    ? "border-red-500/30 bg-red-500/[0.06]"
                    : "border-[#1e1e1e] bg-black/30 hover:border-[#3a3a3a]"
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 flex-shrink-0 rounded-full",
                    run.live ? "animate-pulse bg-red-400" : run.finished ? "bg-emerald-400" : "bg-zinc-500"
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-white">
                    {runTitle(run.target, run.name)}
                    {run.live && (
                      <span className="ml-2 rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 align-middle text-[9px] font-bold text-red-300">
                        LIVE
                      </span>
                    )}
                    {isActive && (
                      <span className="ml-2 rounded border border-red-500/30 px-1.5 py-0.5 align-middle text-[9px] font-bold text-red-300">
                        ACTIVE
                      </span>
                    )}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-[#666]">
                    {shortTarget(run.target)} · {run.scan_mode ?? "scan"} ·{" "}
                    {run.start_time ? relativeTime(run.start_time) : "—"}
                    {run.duration_seconds != null ? ` · ${compactDuration(run.duration_seconds)}` : ""}
                  </span>
                </span>
                <span className="hidden text-right font-mono text-[11px] text-[#777] sm:block">
                  {run.total_tokens != null && <span className="block">{fmtTokens(run.total_tokens)} tok</span>}
                  {run.cost != null && run.cost > 0 && <span className="block">{fmtCost(run.cost)}</span>}
                </span>
                <span className="flex-shrink-0 text-right">
                  <span className="block font-mono text-sm text-white">{total}</span>
                  <span className="block text-[9px] uppercase tracking-widest text-[#666]">findings</span>
                </span>
                <ChevronRight className="h-4 w-4 flex-shrink-0 text-[#555]" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1e1e1e] bg-[rgba(255,255,255,0.02)] px-4 py-3 text-[10px] uppercase tracking-wider text-[#555]">
        <span className="flex items-center gap-2">
          <Clock3 className="h-3 w-3" /> Auto-refresh 2s · rendered from this machine&apos;s runs
        </span>
        <span className="flex items-center gap-2">
          <TrendingUp className="h-3 w-3 text-red-400" /> ARCX / Global dashboard
        </span>
      </div>
    </div>
  );
}
