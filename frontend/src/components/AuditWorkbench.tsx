"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Cpu,
  Download,
  Printer,
  Share2,
} from "lucide-react";

import {
  downloadAuditMarkdown,
  fetchAudit,
  runWhatIfSimulation,
} from "@/lib/api";
import { tierOf } from "@/lib/tier";
import type {
  AuditResponse,
  CitationEdge,
  PaperNode,
  SimulationResponse,
} from "@/lib/types";
import { EpiCiteMark } from "./EpiCiteMark";
import { GraphCanvas } from "./GraphCanvas";
import { IntegrityGauge, TierPill } from "./IntegrityGauge";
import { ModelCardModal } from "./ModelCardModal";
import { PlaybackBar } from "./PlaybackBar";
import { RightDrawer, type DrawerTab } from "./RightDrawer";
import { ThemeSwitch } from "./ThemeSwitch";

interface AuditWorkbenchProps {
  auditId: string;
}

export function AuditWorkbench({ auditId }: AuditWorkbenchProps) {
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = !audit && !error;

  const [activeTab, setActiveTab] = useState<DrawerTab>("brief");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{
    nodeId: string;
    seq: number;
  } | null>(null);

  const [playbackHop, setPlaybackHop] = useState<number>(3);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const [toggledIds, setToggledIds] = useState<string[]>([]);
  const [simulation, setSimulation] = useState<SimulationResponse | null>(null);
  const [simulating, setSimulating] = useState<boolean>(false);
  const [simError, setSimError] = useState<string | null>(null);

  const [modelCardOpen, setModelCardOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAudit(auditId)
      .then((data) => {
        if (!active) return;
        setAudit(data);
        setSelectedNodeId(data.root_node_id);
        setSelectedEdgeId(null);
        setActiveTab("brief");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load audit.");
      });

    return () => {
      active = false;
    };
  }, [auditId]);

  // Hop playback timer (0 -> 1 -> 2 -> 3 at ~750ms per layer)
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setPlaybackHop((prev) => {
        if (prev >= 3) {
          setIsPlaying(false);
          return 3;
        }
        return prev + 1;
      });
    }, 750);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  // Merge active What-If simulation overlays onto base graph cleanly
  const { mergedNodes, mergedEdges } = useMemo<{
    mergedNodes: PaperNode[];
    mergedEdges: CitationEdge[];
  }>(() => {
    if (!audit) return { mergedNodes: [], mergedEdges: [] };
    if (!simulation || simulation.toggled_retracted_ids.length === 0) {
      return { mergedNodes: audit.graph.nodes, mergedEdges: audit.graph.edges };
    }
    const updateMap = new Map(
      simulation.node_updates.map((u) => [u.node_id, u]),
    );
    const nodes: PaperNode[] = audit.graph.nodes.map((n) => {
      const upd = updateMap.get(n.id);
      if (!upd) return n;
      return {
        ...n,
        integrity_score: upd.integrity_score,
        tier: upd.tier,
        per_hop_scores: upd.per_hop_scores,
        score_delta: upd.score_delta,
        is_simulated_retracted: upd.is_simulated_retracted,
        top_upstream_risks: upd.top_upstream_risks,
      };
    });
    const edges: CitationEdge[] = audit.graph.edges.map((e) => {
      const newAttn = simulation.edge_attention_updates[e.id];
      return newAttn !== undefined ? { ...e, attention_weight: newAttn } : e;
    });
    return { mergedNodes: nodes, mergedEdges: edges };
  }, [audit, simulation]);

  const rootNode = useMemo(
    () =>
      mergedNodes.find((n) => n.id === audit?.root_node_id) ??
      mergedNodes[0] ??
      null,
    [mergedNodes, audit],
  );

  const selectedNode = useMemo(
    () => mergedNodes.find((n) => n.id === selectedNodeId) ?? null,
    [mergedNodes, selectedNodeId],
  );

  const selectedEdge = useMemo(
    () => mergedEdges.find((e) => e.id === selectedEdgeId) ?? null,
    [mergedEdges, selectedEdgeId],
  );

  const handleSelectNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setActiveTab("inspector");
  }, []);

  const handleSelectEdge = useCallback(
    (edgeId: string) => {
      setSelectedEdgeId(edgeId);
      const edge = mergedEdges.find((e) => e.id === edgeId);
      if (edge) {
        setSelectedNodeId(edge.target);
      }
      setActiveTab("inspector");
    },
    [mergedEdges],
  );

  const handleFocusNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setActiveTab("inspector");
    setFocusRequest((prev) => ({ nodeId, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleToggleSimulateNode = useCallback(
    async (nodeId: string) => {
      if (!audit) return;
      const nextToggled = toggledIds.includes(nodeId)
        ? toggledIds.filter((id) => id !== nodeId)
        : [...toggledIds, nodeId];

      setToggledIds(nextToggled);
      setSimError(null);

      if (nextToggled.length === 0) {
        setSimulation(null);
        return;
      }

      setSimulating(true);
      try {
        const res = await runWhatIfSimulation({
          auditId: audit.audit_id,
          graphPayload: audit.graph,
          toggledRetractedIds: nextToggled,
        });
        setSimulation(res);
        setPlaybackHop(3);
        setIsPlaying(false);
      } catch (err: unknown) {
        setSimError(
          err instanceof Error ? err.message : "What-If simulation failed.",
        );
      } finally {
        setSimulating(false);
      }
    },
    [audit, toggledIds],
  );

  const handleResetSimulation = useCallback(() => {
    setToggledIds([]);
    setSimulation(null);
    setSimError(null);
  }, []);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev) {
        setPlaybackHop((curr) => (curr >= 3 ? 0 : curr));
      }
      return !prev;
    });
  }, []);

  const handleChangeHop = useCallback((hop: number) => {
    setIsPlaying(false);
    setPlaybackHop(hop);
  }, []);

  const handleCopyShare = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 1800);
    } catch {
      // Clipboard may be unavailable in insecure contexts.
    }
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-bg flex flex-col">
        <header className="h-[68px] border-b border-bd bg-sf px-5 flex items-center justify-between">
          <EpiCiteMark />
          <ThemeSwitch />
        </header>
        <div className="flex-1 p-6 grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
          <div className="rounded-[12px] border border-bd bg-sf2/60 animate-pulse min-h-[500px]" />
          <div className="rounded-[12px] border border-bd bg-sf p-4 flex flex-col gap-3">
            <div className="h-8 rounded-[8px] bg-sf2 animate-pulse" />
            <div className="h-24 rounded-[10px] bg-sf2 animate-pulse" />
            <div className="h-32 rounded-[10px] bg-sf2 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !audit) {
    return (
      <div className="min-h-screen dot-grid-canvas flex flex-col">
        <header className="h-[68px] border-b border-bd bg-sf px-5 flex items-center justify-between">
          <EpiCiteMark />
          <ThemeSwitch />
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-[460px] w-full rounded-[12px] border border-bd bg-sf p-6 flex flex-col gap-4">
            <h1 className="font-serif text-[24px] font-semibold text-tx">
              Audit not found
            </h1>
            <p className="text-[13.5px] text-mu leading-relaxed">
              {error ?? "This audit ID could not be loaded from the backend."}
            </p>
            <Link
              href="/"
              className="inline-flex h-[40px] items-center justify-center gap-2 rounded-[9px] bg-ac px-4 text-[13px] font-semibold text-onac hover:opacity-90 transition-opacity"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to EpiCite launcher
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const displayedRootScore =
    rootNode?.per_hop_scores[playbackHop] ?? audit.integrity_score;
  const displayedRootTier = tierOf(displayedRootScore);
  const retractedDisplayCount =
    audit.stats.retracted_ancestors + toggledIds.length;

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-bg text-tx lg:overflow-hidden print:block print:h-auto print:overflow-visible">
      {/* Top Header / KPI Bar (ui.md §4.1 & §5.1 — 68px, single-row at 1280px & 1440px) */}
      <header className="min-h-[68px] shrink-0 border-b border-bd bg-sf px-4 2xl:px-5 py-2 flex flex-wrap lg:flex-nowrap items-center gap-x-3.5 2xl:gap-x-5 gap-y-2 print:border-b print:px-0">
        <EpiCiteMark />

        <div className="hidden sm:block h-[34px] w-px bg-bd shrink-0" aria-hidden="true" />

        <div className="min-w-0 max-w-[190px] xl:max-w-[250px] 2xl:max-w-[320px] flex flex-col print:max-w-none">
          <h1
            title={audit.root_title}
            className="truncate font-serif text-[16px] xl:text-[17px] font-semibold leading-tight text-tx print:whitespace-normal"
          >
            {audit.root_title}
          </h1>
          <span className="truncate font-mono text-[11px] font-medium text-mu">
            {audit.stats.node_count} nodes · {audit.stats.max_hops} hops ·{" "}
            {audit.cached ? "cached" : "live"}
            {audit.stats.resolved_refs !== null &&
              audit.stats.extracted_refs !== null &&
              ` · ${audit.stats.resolved_refs}/${audit.stats.extracted_refs} refs`}
          </span>
        </div>

        <div className="hidden lg:block flex-1" />

        {/* Integrity Gauge + Tier Pill */}
        <div className="flex items-center gap-2.5 shrink-0">
          <IntegrityGauge score={displayedRootScore} />
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-mu leading-none whitespace-nowrap">
              Epistemic Integrity
            </span>
            <TierPill tier={displayedRootTier} />
          </div>
        </div>

        <div className="hidden md:block h-[34px] w-px bg-bd shrink-0" aria-hidden="true" />

        {/* KPIs: Retracted ancestors & Contradicting edges */}
        <div className="flex items-center gap-3.5 2xl:gap-5 shrink-0">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-mu leading-none whitespace-nowrap">
              Retracted ancestors
            </span>
            <span
              className="font-mono text-[20px] font-semibold leading-tight tabular-nums"
              style={{
                color:
                  retractedDisplayCount > 0 ? "var(--compT)" : "var(--verT)",
              }}
            >
              {retractedDisplayCount}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-mu leading-none whitespace-nowrap">
              Contradicting edges
            </span>
            <span
              className="font-mono text-[20px] font-semibold leading-tight tabular-nums"
              style={{
                color:
                  audit.stats.contradicting_edges > 0
                    ? "var(--contT)"
                    : "var(--mu)",
              }}
            >
              {audit.stats.contradicting_edges}
            </span>
          </div>
        </div>

        <div className="hidden lg:block h-[34px] w-px bg-bd shrink-0 no-print" aria-hidden="true" />

        {/* Actions + Theme Switch */}
        <div className="no-print flex items-center gap-1.5 xl:gap-2 shrink-0 ml-auto lg:ml-0">
          <button
            type="button"
            onClick={handleCopyShare}
            aria-label="Copy share link"
            className="h-[36px] rounded-[9px] border border-bd bg-sf px-2.5 xl:px-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-tx hover:border-mu transition-colors"
          >
            {copiedShare ? (
              <Check className="h-[15px] w-[15px]" style={{ color: "var(--verT)" }} aria-hidden="true" />
            ) : (
              <Share2 className="h-[15px] w-[15px]" aria-hidden="true" />
            )}
            <span className="hidden xl:inline">{copiedShare ? "Copied" : "Share"}</span>
          </button>

          <button
            type="button"
            onClick={() => downloadAuditMarkdown(audit)}
            className="h-[36px] rounded-[9px] border border-bd bg-sf px-2.5 xl:px-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-tx hover:border-mu transition-colors whitespace-nowrap"
          >
            <Download className="h-[15px] w-[15px]" aria-hidden="true" />
            <span>Export .md</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Print forensic audit report"
            title="Print / Save as PDF"
            className="h-[36px] w-[36px] rounded-[9px] border border-bd bg-sf inline-flex items-center justify-center text-tx hover:border-mu transition-colors"
          >
            <Printer className="h-[15px] w-[15px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setModelCardOpen(true)}
            className="h-[36px] rounded-[9px] border border-bd bg-sf px-2.5 xl:px-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-tx hover:border-mu transition-colors whitespace-nowrap"
          >
            <Cpu className="h-[15px] w-[15px]" aria-hidden="true" />
            <span>Model card</span>
          </button>

          <ThemeSwitch />
        </div>
      </header>

      {simError && (
        <div
          className="no-print border-b px-5 py-2 text-[12.5px] font-medium"
          style={{
            backgroundColor: "var(--compS)",
            borderColor: "var(--comp)",
            color: "var(--compT)",
          }}
        >
          {simError}
        </div>
      )}

      {/* Main Split: Interactive Graph Canvas + Right Docked Drawer */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row print:block print:overflow-visible">
        <GraphCanvas
          mode={audit.mode}
          nodes={mergedNodes}
          edges={mergedEdges}
          playbackHop={playbackHop}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          focusRequest={focusRequest}
          onSelectNode={handleSelectNode}
          onSelectEdge={handleSelectEdge}
        />

        <RightDrawer
          activeTab={activeTab}
          onTabChange={setActiveTab}
          brief={audit.brief}
          nodes={mergedNodes}
          edges={mergedEdges}
          selectedNode={selectedNode}
          selectedEdge={selectedEdge}
          simulating={simulating}
          onFocusNode={handleFocusNode}
          onToggleSimulateNode={handleToggleSimulateNode}
        />
      </div>

      {/* Footer: GNN Hop Playback & What-If Status Bar (76px) */}
      <PlaybackBar
        playbackHop={playbackHop}
        isPlaying={isPlaying}
        onTogglePlay={handleTogglePlay}
        onChangeHop={handleChangeHop}
        simulation={simulation}
        onResetSimulation={handleResetSimulation}
      />

      <ModelCardModal
        open={modelCardOpen}
        onClose={() => setModelCardOpen(false)}
      />
    </div>
  );
}
