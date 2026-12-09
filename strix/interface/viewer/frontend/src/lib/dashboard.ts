import type { LoadedRun, TranscriptEvent } from "@/data/serverSource";
import type { VulnerabilitySeverity } from "@/types/issues";

/** Derived, read-only metrics for the Command Center dashboard. */

export interface ToolStat {
  name: string;
  calls: number;
  running: number;
  failed: number;
  lastAt: string | null;
}

export interface TimelineBucket {
  label: string;
  toolCalls: number;
  messages: number;
  findings: number;
  time: number;
}

export interface DashboardMetrics {
  toolCalls: number;
  runningTools: number;
  failedTools: number;
  messages: number;
  topTools: ToolStat[];
  timeline: TimelineBucket[];
  agentStatuses: Record<string, number>;
  activeAgents: number;
  riskScore: number;
  firstEventAt: number | null;
  lastEventAt: number | null;
  elapsedSeconds: number | null;
}

const SEVERITY_WEIGHT: Record<VulnerabilitySeverity, number> = {
  critical: 10,
  high: 7,
  medium: 4,
  low: 1.5,
};

function asString(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function eventTime(event: TranscriptEvent): number {
  const time = new Date(event.timestamp).getTime();
  return Number.isFinite(time) ? time : 0;
}

export function deriveDashboardMetrics(run: LoadedRun | null): DashboardMetrics {
  const events = run?.transcript.events ?? [];
  const agents = run?.transcript.agents ?? [];
  const sorted = [...events].sort((a, b) => eventTime(a) - eventTime(b));

  const tools = new Map<string, ToolStat>();
  const buckets = new Map<number, TimelineBucket>();
  let messages = 0;
  let runningTools = 0;
  let failedTools = 0;
  let firstEventAt: number | null = null;
  let lastEventAt: number | null = null;

  for (const event of sorted) {
    const time = eventTime(event);
    if (time > 0) {
      if (firstEventAt === null) firstEventAt = time;
      lastEventAt = time;
    }
    const bucketTime = time > 0 ? Math.floor(time / 30_000) * 30_000 : 0;
    let bucket = buckets.get(bucketTime);
    if (!bucket) {
      bucket = {
        label: time > 0
          ? new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "—",
        toolCalls: 0,
        messages: 0,
        findings: 0,
        time: bucketTime,
      };
      buckets.set(bucketTime, bucket);
    }

    if (event.type === "chat") {
      messages += 1;
      bucket.messages += 1;
      continue;
    }
    if (event.type !== "tool") continue;

    bucket.toolCalls += 1;
    const status = asString(event.data?.status);
    if (status === "running") runningTools += 1;
    if (status === "failed" || status === "crashed" || status === "error") failedTools += 1;
    const name = asString(event.data?.tool_name) || "tool";
    const stat = tools.get(name) ?? {
      name,
      calls: 0,
      running: 0,
      failed: 0,
      lastAt: null,
    };
    stat.calls += 1;
    if (status === "running") stat.running += 1;
    if (status === "failed" || status === "crashed" || status === "error") stat.failed += 1;
    if (event.timestamp) stat.lastAt = event.timestamp;
    tools.set(name, stat);
  }

  const agentStatuses: Record<string, number> = {};
  for (const agent of agents) {
    agentStatuses[agent.status] = (agentStatuses[agent.status] ?? 0) + 1;
  }

  const riskScore = (run?.vulnerabilities ?? []).reduce((sum, vuln) => {
    return sum + (SEVERITY_WEIGHT[vuln.severity] ?? 1.5);
  }, 0);

  const timeline = [...buckets.values()]
    .sort((a, b) => a.time - b.time)
    .slice(-24);

  return {
    toolCalls: tools.size ? [...tools.values()].reduce((n, t) => n + t.calls, 0) : 0,
    runningTools,
    failedTools,
    messages,
    topTools: [...tools.values()].sort((a, b) => b.calls - a.calls).slice(0, 8),
    timeline,
    agentStatuses,
    activeAgents: agents.filter((a) => a.status === "running" || a.status === "waiting").length,
    riskScore: Math.round(riskScore * 10) / 10,
    firstEventAt,
    lastEventAt,
    elapsedSeconds:
      firstEventAt !== null && lastEventAt !== null
        ? Math.max(0, Math.round((lastEventAt - firstEventAt) / 1000))
        : null,
  };
}

export function compactDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function relativeTime(timestamp: string | null): string {
  if (!timestamp) return "—";
  const time = new Date(timestamp).getTime();
  if (!Number.isFinite(time)) return "—";
  const delta = Math.max(0, Date.now() - time);
  if (delta < 5_000) return "just now";
  if (delta < 60_000) return `${Math.floor(delta / 1000)}s ago`;
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  return `${Math.floor(delta / 3_600_000)}h ago`;
}

export function shortTarget(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    const url = new URL(value);
    return url.host + (url.pathname === "/" ? "" : url.pathname);
  } catch {
    return value.length > 48 ? `${value.slice(0, 45)}…` : value;
  }
}
