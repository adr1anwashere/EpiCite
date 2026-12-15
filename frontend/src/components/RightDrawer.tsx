"use client";

import { Fragment, useMemo } from "react";
import { AlertTriangle, ExternalLink, RotateCcw, Undo2 } from "lucide-react";

import { TIER_CSS_VARS, TIER_LABEL, tierOf } from "@/lib/tier";
import type { CitationEdge, ForensicBrief, PaperNode } from "@/lib/types";
import { TierPill } from "./IntegrityGauge";

export type DrawerTab = "brief" | "inspector";

interface RightDrawerProps {
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  brief: ForensicBrief;
  nodes: PaperNode[];
  edges: CitationEdge[];
  selectedNode: PaperNode | null;
  selectedEdge: CitationEdge | null;
  simulating: boolean;
  onFocusNode: (nodeId: string) => void;
  onToggleSimulateNode: (nodeId: string) => void;
}

const DOI_CHIP_RE = /\[(10\.\d{4,9}\/[^\]\s]+)\]/gi;

function renderTextWithDoiChips(
  text: string,
  doiToNodeId: Map<string, string>,
  onFocusNode: (nodeId: string) => void,
) {
  const parts: Array<string | { doi: string; nodeId: string | undefined }> = [];
  let lastIndex = 0;
  for (const match of text.matchAll(DOI_CHIP_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      parts.push(text.slice(lastIndex, idx));
    }
    const doi = match[1].toLowerCase();
    parts.push({ doi, nodeId: doiToNodeId.get(doi) });
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.map((part, i) => {
    if (typeof part === "string") {
      return <Fragment key={i}>{part}</Fragment>;
    }
    if (part.nodeId) {
      const targetId = part.nodeId;
      return (
        <button
          key={`${part.doi}-${i}`}
          type="button"
          onClick={() => onFocusNode(targetId)}
          title={`Focus paper ${part.doi} on graph`}
          className="mx-0.5 inline-flex items-center rounded-[6px] px-1.5 py-[1px] font-mono text-[11.5px] font-medium transition-opacity hover:opacity-85 align-baseline"
          style={{
            backgroundColor: "var(--acs)",
            color: "var(--hlT)",
          }}
        >
          {part.doi}
        </button>
      );
    }
    return (
      <span
        key={`${part.doi}-${i}`}
        className="mx-0.5 inline-flex rounded-[6px] px-1.5 py-[1px] font-mono text-[11.5px] font-medium bg-sf2 text-mu"
      >
        {part.doi}
      </span>
    );
  });
}

export function RightDrawer({
  activeTab,
  onTabChange,
  brief,
  nodes,
  edges,
  selectedNode,
  selectedEdge,
  simulating,
  onFocusNode,
  onToggleSimulateNode,
}: RightDrawerProps) {
  const nodeMap = useMemo(
    () => new Map(nodes.map((n) => [n.id, n])),
    [nodes],
  );

  const doiToNodeId = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of nodes) {
      if (n.doi) map.set(n.doi.toLowerCase(), n.id);
    }
    return map;
  }, [nodes]);

  // Resolve edge to display in Inspector: explicit clicked edge, or strongest edge touching selectedNode
  const inspectedEdge = useMemo<CitationEdge | null>(() => {
    if (selectedEdge) return selectedEdge;
    if (!selectedNode) return edges[0] ?? null;
    const touching = edges
      .filter(
        (e) => e.target === selectedNode.id || e.source === selectedNode.id,
      )
      .sort((a, b) => b.attention_weight - a.attention_weight);
    return touching[0] ?? null;
  }, [selectedEdge, selectedNode, edges]);

  const edgeSourceLabel = inspectedEdge
    ? nodeMap.get(inspectedEdge.source)?.short_label ?? inspectedEdge.source
    : "";
  const edgeTargetLabel = inspectedEdge
    ? nodeMap.get(inspectedEdge.target)?.short_label ?? inspectedEdge.target
    : "";

  const sortedTableNodes = useMemo(
    () =>
      nodes
        .slice()
        .sort((a, b) => a.hop - b.hop || a.integrity_score - b.integrity_score),
    [nodes],
  );

  return (
    <aside
      aria-label="Audit details drawer"
      className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-bd bg-sf flex flex-col max-h-[60vh] lg:max-h-none overflow-hidden print:w-full print:max-h-none print:border-l-0 print:border-t print:overflow-visible"
    >
      {/* Equal-width 44px tab row (ui.md §5.5) */}
      <div
        role="tablist"
        aria-label="Drawer views"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            onTabChange(activeTab === "brief" ? "inspector" : "brief");
          }
        }}
        className="no-print h-[44px] shrink-0 grid grid-cols-2 border-b border-bd"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "brief"}
          onClick={() => onTabChange("brief")}
          className="h-full text-[13px] transition-colors flex items-center justify-center"
          style={
            activeTab === "brief"
              ? {
                  backgroundColor: "var(--acs)",
                  color: "var(--tx)",
                  fontWeight: 700,
                  borderBottom: "2px solid var(--ac)",
                }
              : {
                  backgroundColor: "transparent",
                  color: "var(--mu)",
                  fontWeight: 600,
                }
          }
        >
          Forensic brief
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "inspector"}
          onClick={() => onTabChange("inspector")}
          className="h-full text-[13px] transition-colors flex items-center justify-center"
          style={
            activeTab === "inspector"
              ? {
                  backgroundColor: "var(--acs)",
                  color: "var(--tx)",
                  fontWeight: 700,
                  borderBottom: "2px solid var(--ac)",
                }
              : {
                  backgroundColor: "transparent",
                  color: "var(--mu)",
                  fontWeight: 600,
                }
          }
        >
          Inspector
        </button>
      </div>

      {/* Drawer body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4 print:overflow-visible print:px-0">
        {activeTab === "brief" ? (
          <div key="tab-brief" className="epicite-tab-fade flex flex-col gap-4">
            <div className="rounded-[9px] border border-bd bg-sf2 px-3 py-2 font-mono text-[11px] font-medium text-mu">
              {brief.generator === "deterministic_fallback"
                ? `Deterministic fallback brief · ${brief.grounded_node_count} verified nodes`
                : `Grounded in ${brief.grounded_node_count} verified nodes · ${brief.generator}`}
            </div>

            <section className="flex flex-col gap-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                Executive Verdict
              </h3>
              <p className="text-[13.5px] leading-[1.6] text-tx">
                {renderTextWithDoiChips(brief.verdict, doiToNodeId, onFocusNode)}
              </p>
            </section>

            {brief.critical_paths.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                  Critical Contagion Paths
                </h3>
                <ul className="flex flex-col gap-2">
                  {brief.critical_paths.map((item, idx) => (
                    <li
                      key={idx}
                      className="rounded-[10px] border border-bd bg-sf2 px-3 py-2 text-[12.5px] leading-[1.55] text-tx"
                    >
                      {renderTextWithDoiChips(item, doiToNodeId, onFocusNode)}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {brief.contradiction_signals.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                  Contradiction &amp; Replication Signals
                </h3>
                <ul className="flex flex-col gap-2">
                  {brief.contradiction_signals.map((item, idx) => (
                    <li
                      key={idx}
                      className="rounded-[10px] border border-bd bg-sf px-3 py-2 text-[12.5px] leading-[1.55] text-tx"
                    >
                      {renderTextWithDoiChips(item, doiToNodeId, onFocusNode)}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="flex flex-col gap-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                Researcher Recommendation
              </h3>
              <p className="text-[13px] leading-[1.6] text-tx">
                {renderTextWithDoiChips(
                  brief.recommendation,
                  doiToNodeId,
                  onFocusNode,
                )}
              </p>
            </section>

            {/* Accessible & print-friendly node summary table (ui.md §5.4a & §9) */}
            <section className="flex flex-col gap-2 border-t border-bd pt-3">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                Audited Papers ({sortedTableNodes.length})
              </h3>
              <div className="rounded-[10px] border border-bd overflow-hidden">
                <table className="w-full text-left text-[11.5px] border-collapse">
                  <thead>
                    <tr className="bg-sf2 border-b border-bd text-mu font-semibold">
                      <th className="px-2.5 py-1.5">Paper</th>
                      <th className="px-2 py-1.5 text-center">Hop</th>
                      <th className="px-2.5 py-1.5 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedTableNodes.map((n) => {
                      const t = n.is_simulated_retracted ? "comp" : tierOf(n.integrity_score);
                      const vars = TIER_CSS_VARS[t];
                      return (
                        <tr
                          key={n.id}
                          onClick={() => onFocusNode(n.id)}
                          className="border-b border-bd last:border-b-0 hover:bg-sf2 cursor-pointer transition-colors"
                        >
                          <td className="px-2.5 py-1.5 font-medium text-tx truncate max-w-[180px]">
                            {n.short_label}
                            {(n.is_retracted || n.is_simulated_retracted) && (
                              <span
                                className="ml-1.5 text-[10.5px] font-semibold"
                                style={{ color: "var(--compT)" }}
                              >
                                · {n.is_simulated_retracted ? "Sim." : "Retracted"}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-center font-mono text-mu">
                            {n.hop}
                          </td>
                          <td
                            className="px-2.5 py-1.5 text-right font-mono font-semibold"
                            style={{ color: vars.text }}
                          >
                            {Math.round(n.integrity_score)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : selectedNode ? (
          <div key={`tab-insp-${selectedNode.id}`} className="epicite-tab-fade flex flex-col gap-4">
            {/* 1. Node Header (ui.md §5.5) */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-serif text-[21px] font-semibold leading-snug text-tx">
                  {selectedNode.short_label}
                </h2>
                <TierPill
                  tier={
                    selectedNode.is_simulated_retracted
                      ? "comp"
                      : tierOf(selectedNode.integrity_score)
                  }
                />
              </div>

              <p className="text-[12.5px] leading-snug text-tx">
                {selectedNode.title}
              </p>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] font-medium text-mu">
                {selectedNode.doi ? (
                  <a
                    href={`https://doi.org/${selectedNode.doi}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--hlT)" }}
                  >
                    doi: {selectedNode.doi}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : (
                  <span>no DOI</span>
                )}
                <span>·</span>
                <span>Hop {selectedNode.hop}</span>
                {selectedNode.cited_by_count > 0 && (
                  <>
                    <span>·</span>
                    <span>{selectedNode.cited_by_count.toLocaleString()} cites</span>
                  </>
                )}
              </div>

              {(selectedNode.is_retracted ||
                selectedNode.has_expression_of_concern) && (
                <div
                  className="mt-1 rounded-[10px] border p-2.5 text-[12px] flex flex-col gap-1"
                  style={{
                    backgroundColor: "var(--compS)",
                    borderColor: "var(--comp)",
                    color: "var(--compT)",
                  }}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {selectedNode.is_retracted
                        ? `Retracted${selectedNode.retraction_date ? ` · ${selectedNode.retraction_date}` : ""}`
                        : "Expression of concern"}
                    </span>
                  </div>
                  {selectedNode.retraction_reason && (
                    <p className="text-[11.5px] leading-snug opacity-95">
                      {selectedNode.retraction_reason}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* 2. Integrity by GNN Layer (ui.md §5.5 exact 4-bar breakdown) */}
            <section className="flex flex-col gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                Integrity by GNN Layer
              </h3>
              <div className="flex flex-col gap-2">
                {["Hop 0 · own", "Hop 1", "Hop 2", "Hop 3 · final"].map(
                  (label, idx) => {
                    const val = Math.max(
                      0,
                      Math.min(100, Math.round(selectedNode.per_hop_scores[idx] ?? 0)),
                    );
                    const t =
                      selectedNode.is_simulated_retracted && idx === 0
                        ? "comp"
                        : tierOf(val);
                    const vars = TIER_CSS_VARS[t];
                    return (
                      <div key={label} className="flex items-center gap-2.5">
                        <span className="w-[78px] shrink-0 text-[12px] font-medium text-tx">
                          {label}
                        </span>
                        <div className="flex-1 h-2 rounded-[4px] bg-sf2 overflow-hidden">
                          <div
                            className="h-full rounded-[4px] transition-all duration-300"
                            style={{
                              width: `${val}%`,
                              backgroundColor: vars.ink,
                            }}
                          />
                        </div>
                        <span className="w-[34px] shrink-0 text-right font-mono text-[12px] font-semibold text-tx">
                          {val}
                        </span>
                      </div>
                    );
                  },
                )}
              </div>
            </section>

            {/* 3. Top Upstream Risk (Attention α) */}
            <section className="flex flex-col gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                Top Upstream Risk (Attention α)
              </h3>
              {selectedNode.top_upstream_risks.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {selectedNode.top_upstream_risks.map((risk, idx) => (
                    <button
                      key={`${risk.node_id}-${idx}`}
                      type="button"
                      onClick={() => onFocusNode(risk.node_id)}
                      className="w-full rounded-[10px] border border-bd bg-sf2 px-3 py-2 flex items-center justify-between gap-2 text-left hover:border-mu transition-colors"
                    >
                      <span className="min-w-0 truncate text-[12.5px] font-semibold text-tx">
                        {risk.label}
                        {(risk.is_retracted || risk.is_simulated_retracted) && (
                          <span
                            className="ml-1.5 font-semibold"
                            style={{ color: "var(--compT)" }}
                          >
                            · {risk.is_simulated_retracted ? "Simulated" : "Retracted"}
                          </span>
                        )}
                      </span>
                      <span
                        className="shrink-0 font-mono text-[12px] font-semibold"
                        style={{
                          color: idx === 0 ? "var(--hlT)" : "var(--mu)",
                        }}
                      >
                        {risk.attention.toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rounded-[10px] border border-bd bg-sf2 px-3 py-2 text-[12px] text-mu">
                  Root source node — no upstream ancestors in this crawl.
                </div>
              )}
            </section>

            {/* 4. Edge NLI Stance Readout */}
            {inspectedEdge && (
              <section className="flex flex-col gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu truncate">
                  Edge · {edgeSourceLabel} → {edgeTargetLabel} (NLI)
                </h3>

                <div className="flex flex-col gap-2">
                  {[
                    {
                      label: "Supports",
                      prob: inspectedEdge.p_support,
                      fill: "var(--ver)",
                    },
                    {
                      label: "Contradicts",
                      prob: inspectedEdge.p_contradict,
                      fill: "var(--comp)",
                    },
                    {
                      label: "Neutral",
                      prob: inspectedEdge.p_neutral,
                      fill: "var(--mu)",
                    },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center gap-2.5">
                      <span className="w-[74px] shrink-0 text-[12px] font-medium text-tx">
                        {row.label}
                      </span>
                      <div className="flex-1 h-2 rounded-[4px] bg-sf2 overflow-hidden">
                        <div
                          className="h-full rounded-[4px] transition-all duration-300"
                          style={{
                            width: `${Math.round(row.prob * 100)}%`,
                            backgroundColor: row.fill,
                          }}
                        />
                      </div>
                      <span className="w-[34px] shrink-0 text-right font-mono text-[12px] font-semibold text-tx">
                        .{Math.round(row.prob * 100)
                          .toString()
                          .padStart(2, "0")}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[11px] font-medium text-mu">
                    stance_source: {inspectedEdge.stance_source}
                  </span>
                  {inspectedEdge.stance_source === "metadata_fallback" && (
                    <span className="rounded-full border border-bd bg-sf2 px-2 py-[2px] text-[10.5px] font-semibold text-mu">
                      Unverified / Metadata Only
                    </span>
                  )}
                </div>

                {inspectedEdge.evidence_snippet && (
                  <p className="rounded-[9px] border border-bd bg-sf2 px-2.5 py-2 text-[11.5px] leading-relaxed text-mu line-clamp-4">
                    “{inspectedEdge.evidence_snippet}”
                  </p>
                )}
              </section>
            )}

            {/* 5. What-If Simulate Retraction Button (ui.md §5.2 & §5.5) */}
            <div className="no-print pt-1">
              {selectedNode.is_retracted ? (
                <div className="w-full h-[44px] rounded-[10px] border border-bd bg-sf2 px-4 flex items-center justify-center text-[12.5px] font-semibold text-mu">
                  Already formally retracted ({TIER_LABEL[tierOf(selectedNode.integrity_score)]})
                </div>
              ) : selectedNode.is_simulated_retracted ? (
                <button
                  type="button"
                  disabled={simulating}
                  onClick={() => onToggleSimulateNode(selectedNode.id)}
                  className="w-full h-[44px] rounded-[10px] px-4 flex items-center justify-center gap-2 text-[13px] font-bold transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--comp)",
                    color: "var(--onac)",
                  }}
                >
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {simulating ? "Recalculating EpiGNN…" : "Retraction simulated · Undo"}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={simulating}
                  onClick={() => onToggleSimulateNode(selectedNode.id)}
                  className="w-full h-[44px] rounded-[10px] px-4 flex items-center justify-center gap-2 text-[13px] font-bold transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--compS)",
                    color: "var(--compT)",
                    border: "1.5px solid var(--comp)",
                  }}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {simulating
                      ? "Recalculating EpiGNN…"
                      : "Simulate retraction of this paper"}
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="py-10 text-center text-[13px] text-mu">
            Click any paper node or citation edge on the canvas to inspect its GNN layers and NLI probabilities.
          </div>
        )}
      </div>
    </aside>
  );
}
