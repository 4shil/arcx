import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  MessagesSquare,
  Play,
  Radio,
  TerminalSquare,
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
import { deriveDashboardMetrics, relativeTime, shortTarget } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

function parseTime(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Dedicated live agent-chat page. Pick a run (defaults to the live one, else
 * the active/latest run) and an agent, then watch that agent's messages and
 * tool calls stream in. A live run polls every 2s; a finished run is static.
 */
export default function LiveAgentChat({
  initialRuns,
  activeRun,
  onSelectRun,
  onBack,
}: {
  initialRuns: RunsPayload | null;
  activeRun: string | null;
  onSelectRun: (name: string) => void;
  onBack: () => void;
}) {
  const [runs, setRuns] = useState<RunListEntry[]>(initialRuns?.runs ?? []);
  const [runName, setRunName] = useState<string | null>(null);
  const [detail, setDetail] = useState<LoadedRun | null>(null);
  const [chatAgentId, setChatAgentId] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Poll the run list for liveness + new runs.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const payload = await fetchRuns();
        if (!cancelled) setRuns(payload.runs);
      } catch {
        /* best-effort */
      }
    };
    void load();
    const id = setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  // Default selection: live run first, then the active run, then the latest.
  useEffect(() => {
    if (runName && runs.some((r) => r.name === runName)) return;
    const preferred = runs.find((r) => r.live) ?? runs.find((r) => r.name === activeRun) ?? runs[0];
    if (preferred) setRunName(preferred.name);
  }, [runs, runName, activeRun]);

  const selectedEntry = runs.find((r) => r.name === runName) ?? null;
  const isLive = selectedEntry?.live === true;

  // Load the selected run's transcript; poll only while it is live.
  useEffect(() => {
    if (!runName) return;
    let cancelled = false;
    const load = async () => {
      try {
        const full = await fetchAll(runName);
        if (!cancelled) setDetail(full);
      } catch {
        /* best-effort */
      }
    };
    void load();
    if (!isLive) return () => {
      cancelled = true;
    };
    const id = setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [runName, isLive]);

  // Default to a running agent; keep the operator's pick while it exists.
  useEffect(() => {
    if (!detail) return;
    const agents = detail.transcript.agents;
    if (chatAgentId && agents.some((a) => a.id === chatAgentId)) return;
    const preferred = agents.find((a) => a.status === "running") ?? agents[0];
    if (preferred) setChatAgentId(preferred.id);
  }, [detail, chatAgentId]);

  const chatAgent = detail?.transcript.agents.find((a) => a.id === chatAgentId) ?? null;

  const agentCounts = useMemo(() => {
    const counts = new Map<string, { messages: number; tools: number }>();
    for (const e of detail?.transcript.events ?? []) {
      const c = counts.get(e.agent_id) ?? { messages: 0, tools: 0 };
      if (e.type === "chat") c.messages += 1;
      else if (e.type === "tool") c.tools += 1;
      counts.set(e.agent_id, c);
    }
    return counts;
  }, [detail]);

  const chatEvents = useMemo(() => {
    if (!detail || !chatAgentId) return [];
    return detail.transcript.events
      .filter((e) => e.agent_id === chatAgentId)
      .sort((a, b) => parseTime(a.timestamp) - parseTime(b.timestamp))
      .slice(-60);
  }, [detail, chatAgentId]);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatEvents.length, chatAgentId, runName]);

  const metrics = useMemo(() => deriveDashboardMetrics(detail), [detail]);
  const sev = useMemo(
    () => (detail ? severityCounts(detail.vulnerabilities) : null),
    [detail]
  );

  return (
    <div className="animate-page-in space-y-4">
      <button
        onClick={onBack}
        className="cursor-pointer inline-flex items-center gap-1.5 text-sm text-[#888] transition-colors hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Global dashboard
      </button>

      {/* Header */}
      <div className="relative overflow-hidden rounded-xl border border-red-500/20 bg-[radial-gradient(circle_at_top_left,rgba(239,68,68,0.14),transparent_55%),linear-gradient(160deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01))] p-5">
        <div className="relative flex flex-wrap items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10">
            <MessagesSquare className="h-5 w-5 text-red-400" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-red-400">
              Live Agent Chat
            </p>
            <h1 className="mt-0.5 truncate text-xl font-semibold text-white">
              {detail
                ? runTitle(detail.summary.targets[0] ?? null, detail.summary.runName ?? runName ?? "Run")
                : "Loading run…"}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#888]">
              <span className="font-mono">{shortTarget(selectedEntry?.target ?? detail?.summary.targets[0])}</span>
              <span className="text-[#333]">·</span>
              <span className="capitalize">{selectedEntry?.scan_mode ?? detail?.summary.scanMode ?? "scan"}</span>
              <span className="text-[#333]">·</span>
              <span>{detail?.transcript.agents.length ?? 0} agents</span>
              <span className="text-[#333]">·</span>
              <span>{metrics.toolCalls} tool calls</span>
              {sev && (
                <>
                  <span className="text-[#333]">·</span>
                  <span>{detail?.vulnerabilities.length ?? 0} findings</span>
                </>
              )}
            </p>
          </div>
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-red-300">
              <Radio className="h-3 w-3 animate-pulse" />
              LIVE · STREAMING
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2a2a2a] px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-[#888]">
              RECORDED CHAT
            </span>
          )}
          {runName && (
            <button
              onClick={() => onSelectRun(runName)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black transition-opacity hover:opacity-90"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Command Center
            </button>
          )}
        </div>

        {/* Run picker */}
        <div className="relative mt-4 flex flex-wrap gap-1.5">
          {runs.slice(0, 10).map((run) => (
            <button
              key={run.name}
              onClick={() => {
                setRunName(run.name);
                setChatAgentId(null);
                setDetail(null);
              }}
              className={cn(
                "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                run.name === runName
                  ? "border-red-500/40 bg-red-500/10 text-red-200"
                  : "border-[#2a2a2a] text-[#aaa] hover:border-[#444] hover:text-white"
              )}
              title={run.name}
            >
              {run.live && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-red-400 align-middle" />}
              <span className="max-w-[180px] truncate align-middle">{runTitle(run.target, run.name)}</span>
            </button>
          ))}
          {runs.length === 0 && <span className="text-xs text-[#666]">No runs yet on this machine.</span>}
        </div>
      </div>

      {/* Chat layout: agents rail + conversation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <section className="min-w-0 rounded-xl border border-[#242424] bg-[rgba(255,255,255,0.025)] p-3">
          <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#777]">
            Agents ({detail?.transcript.agents.length ?? 0})
          </h2>
          <div className="space-y-1.5">
            {!detail && <p className="px-1 py-3 text-xs text-[#666]">Loading agents…</p>}
            {detail?.transcript.agents.length === 0 && (
              <p className="px-1 py-3 text-xs text-[#666]">No agents spawned in this run yet.</p>
            )}
            {detail?.transcript.agents.map((agent) => {
              const counts = agentCounts.get(agent.id) ?? { messages: 0, tools: 0 };
              const selected = agent.id === chatAgentId;
              return (
                <button
                  key={agent.id}
                  onClick={() => setChatAgentId(agent.id)}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors",
                    selected
                      ? "border-red-500/40 bg-red-500/[0.08]"
                      : "border-[#1e1e1e] bg-black/30 hover:border-[#3a3a3a]"
                  )}
                >
                  <span
                    className={cn(
                      "h-2 w-2 flex-shrink-0 rounded-full",
                      agent.status === "running"
                        ? "animate-pulse bg-red-400"
                        : agent.status === "completed"
                          ? "bg-emerald-400"
                          : agent.status === "failed" || agent.status === "crashed"
                            ? "bg-red-500"
                            : "bg-amber-300"
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-white">{agent.name}</span>
                    <span className="block text-[10px] text-[#666]">
                      {counts.messages} messages · {counts.tools} tool calls
                    </span>
                  </span>
                  <span className="flex-shrink-0 text-[10px] capitalize text-[#888]">{agent.status}</span>
                </button>
              );
            })}
          </div>
          {sev && detail && detail.vulnerabilities.length > 0 && (
            <div className="mt-4 border-t border-[#1e1e1e] px-1 pt-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#777]">
                <AlertTriangle className="h-3 w-3" /> Findings in this run
              </p>
              <p className="font-mono text-[11px] text-[#bbb]">
                <span className="text-red-400">{sev.critical} critical</span> ·{" "}
                <span className="text-orange-400">{sev.high} high</span> ·{" "}
                <span className="text-amber-300">{sev.medium} medium</span> ·{" "}
                <span className="text-blue-300">{sev.low} low</span>
              </p>
            </div>
          )}
        </section>

        <section className="flex min-w-0 flex-col rounded-xl border border-[#242424] bg-[rgba(255,255,255,0.025)] p-3">
          <div className="mb-2 flex items-center gap-2 px-1">
            <Bot className="h-4 w-4 text-red-400" aria-hidden="true" />
            <h2 className="text-[13px] font-semibold text-white">
              {chatAgent ? chatAgent.name : "Agent chat"}
            </h2>
            {chatAgent && (
              <span className="text-[11px] capitalize text-[#888]">{chatAgent.status}</span>
            )}
            {isLive && (
              <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[0.16em] text-red-300">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-500" />
                </span>
                STREAMING
              </span>
            )}
          </div>
          <div
            ref={chatScrollRef}
            className="scrollbar-thin max-h-[62vh] min-h-[320px] flex-1 space-y-2 overflow-y-auto rounded-lg border border-[#1e1e1e] bg-black/40 p-3"
          >
            {chatEvents.length === 0 && (
              <p className="py-10 text-center text-sm text-[#666]">
                No messages yet from {chatAgent?.name ?? "this agent"}
                {isLive ? " — waiting for the agent to speak…" : "."}
              </p>
            )}
            {chatEvents.map((ev, i) =>
              ev.type === "chat" ? (
                <div
                  key={ev.id || i}
                  className={cn("flex", ev.data?.role === "user" ? "justify-end" : "justify-start")}
                >
                  <div
                    className={cn(
                      "max-w-[85%] rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed",
                      ev.data?.role === "user"
                        ? "bg-white text-black"
                        : "border border-[#242424] bg-[rgba(255,255,255,0.04)] text-[#e5e5e5]"
                    )}
                  >
                    <p className="mb-0.5 text-[9px] uppercase tracking-widest opacity-60">
                      {String(ev.data?.role ?? "assistant")} · {relativeTime(ev.timestamp)}
                    </p>
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {String(ev.data?.content ?? "").slice(0, 6000)}
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  key={ev.id || i}
                  className="flex items-center gap-2 font-mono text-[11px] text-[#888]"
                >
                  <TerminalSquare className="h-3 w-3 flex-shrink-0 text-red-400" />
                  <span className="truncate text-[#bbb]">{String(ev.data?.tool_name ?? "tool")}</span>
                  <span className="capitalize">{String(ev.data?.status ?? "")}</span>
                  <span className="ml-auto flex-shrink-0 text-[#555]">{relativeTime(ev.timestamp)}</span>
                </div>
              )
            )}
          </div>
          <p className="mt-2 px-1 text-[10px] uppercase tracking-wider text-[#555]">
            {isLive ? "Live · auto-refreshing every 2s" : "Recorded · this run is finished"}
          </p>
        </section>
      </div>
    </div>
  );
}
