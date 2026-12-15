"use client";

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileText,
  GitBranch,
  Loader2,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";

import {
  fetchSampleBib,
  fetchShowcases,
  pingHealth,
  streamPaperAudit,
  uploadBibliographyFile,
} from "@/lib/api";
import { TIER_CSS_VARS } from "@/lib/tier";
import type {
  HealthResponse,
  SSEStageEvent,
  ShowcaseSummary,
} from "@/lib/types";
import { EpiCiteMark } from "./EpiCiteMark";
import { IntegrityGauge, TierPill } from "./IntegrityGauge";
import { ModelCardModal } from "./ModelCardModal";
import { ThemeSwitch } from "./ThemeSwitch";

type InputTab = "paper" | "upload";

const QUICK_EXAMPLES = [
  { label: "Lesné 2006 (Retracted)", query: "10.1038/nature04533" },
  { label: "LK-99 (arXiv:2307.12008)", query: "2307.12008" },
  { label: "Wakefield 1998", query: "10.1016/S0140-6736(97)11096-0" },
  { label: "Attention Is All You Need", query: "10.48550/arXiv.1706.03762" },
] as const;

const PIPELINE_STEPS = [
  { step: 1, label: "Crawling citation tree (OpenAlex + Retraction Watch)" },
  { step: 2, label: "Scoring stance with PyTorch NLI" },
  { step: 3, label: "Propagating contagion via EpiGNN" },
  { step: 4, label: "Writing grounded Forensic Brief" },
] as const;

export function LauncherClient() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<InputTab>("paper");
  const [query, setQuery] = useState("");
  const [maxHops, setMaxHops] = useState<2 | 3>(3);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [running, setRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [stageDetail, setStageDetail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showcases, setShowcases] = useState<ShowcaseSummary[]>([]);
  const [loadingShowcases, setLoadingShowcases] = useState(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [modelCardOpen, setModelCardOpen] = useState(false);

  useEffect(() => {
    let active = true;
    // Silent warm-up ping for HF Spaces backend + load 4 frozen showcases
    pingHealth().then((h) => {
      if (active) setHealth(h);
    });
    fetchShowcases()
      .then((items) => {
        if (active) setShowcases(items);
      })
      .catch(() => {
        // Keep graceful empty state if backend is offline.
      })
      .finally(() => {
        if (active) setLoadingShowcases(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handlePaperSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2 || running) return;

    setRunning(true);
    setError(null);
    setCurrentStep(1);
    setStageDetail(`Resolving "${trimmed}"`);

    try {
      const audit = await streamPaperAudit(
        trimmed,
        maxHops,
        (evt: SSEStageEvent) => {
          setCurrentStep(evt.step);
          if (evt.detail) setStageDetail(evt.detail);
        },
      );
      router.push(`/audit/${encodeURIComponent(audit.audit_id)}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not complete audit.");
      setRunning(false);
    }
  };

  const runFileUpload = async (file: File) => {
    if (running) return;
    setRunning(true);
    setError(null);
    setCurrentStep(1);
    setStageDetail(`Extracting references from ${file.name}`);

    try {
      const stepTimer1 = window.setTimeout(() => {
        setCurrentStep(2);
        setStageDetail("Scoring bibliography citation edges with PyTorch NLI");
      }, 2200);
      const stepTimer2 = window.setTimeout(() => {
        setCurrentStep(3);
        setStageDetail("Running 3-layer EpiGNN contagion propagation");
      }, 4500);

      const audit = await uploadBibliographyFile(file);
      window.clearTimeout(stepTimer1);
      window.clearTimeout(stepTimer2);
      setCurrentStep(4);
      router.push(`/audit/${encodeURIComponent(audit.audit_id)}`);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not audit uploaded bibliography.",
      );
      setRunning(false);
    }
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    await runFileUpload(selectedFile);
  };

  const handleTrySampleBib = async () => {
    if (running) return;
    setError(null);
    try {
      const bibText = await fetchSampleBib();
      const sampleFile = new File([bibText], "sample_bibliography.bib", {
        type: "text/plain",
      });
      setSelectedFile(sampleFile);
      setTab("upload");
      await runFileUpload(sampleFile);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not load sample bibliography.",
      );
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) setSelectedFile(file);
  };

  return (
    <div className="min-h-screen dot-grid-canvas flex flex-col">
      {/* Top Bar (ui.md §5.1 & §5.7 — 68px) */}
      <header className="h-[68px] border-b border-bd bg-sf px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <EpiCiteMark asLink={false} />
          {health && (
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-bd bg-sf2 px-2.5 py-1 font-mono text-[11px] font-medium text-mu">
              <span
                aria-hidden="true"
                className="epicite-live-dot h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "var(--ver)" }}
              />
              {health.retraction_watch_count.toLocaleString()} retractions indexed · PyTorch{" "}
              {health.pytorch_version}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setModelCardOpen(true)}
            className="h-[36px] rounded-[9px] border border-bd bg-sf px-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-tx hover:border-mu transition-colors"
          >
            <Cpu className="h-[15px] w-[15px]" aria-hidden="true" />
            <span>Model card</span>
          </button>
          <ThemeSwitch />
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1140px] mx-auto px-5 py-8 md:py-10 flex flex-col gap-8">
        {/* Hero + Unified Action Box */}
        <section className="epicite-fade-up flex flex-col items-center text-center gap-5">
          <div className="flex flex-col items-center gap-2.5 max-w-[740px]">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
              Epidemiology for Scientific Citations
            </span>
            <h1
              className="font-serif font-semibold leading-[1.12] tracking-[-0.015em] text-tx"
              style={{ fontSize: "clamp(34px, 4.4vw, 52px)" }}
            >
              See the hidden blast radius of retracted science.
            </h1>
            <p className="text-[15px] leading-relaxed text-mu max-w-[620px]">
              Trace how retractions and failed replications ripple across up to three citation
              hops using OpenAlex, Retraction Watch, PyTorch NLI, and our pure-PyTorch{" "}
              <span className="font-mono text-[13.5px] text-tx">EpiGNN</span>.
            </p>
          </div>

          {/* Search / Upload Card (ui.md §5.7) */}
          <div className="w-full max-w-[760px] rounded-[12px] border border-bd bg-sf overflow-hidden text-left">
            <div
              role="tablist"
              aria-label="Audit input mode"
              className="h-[44px] grid grid-cols-2 border-b border-bd"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "paper"}
                onClick={() => {
                  setTab("paper");
                  setError(null);
                }}
                className="h-full inline-flex items-center justify-center gap-2 text-[13px] transition-colors"
                style={
                  tab === "paper"
                    ? {
                        backgroundColor: "var(--acs)",
                        color: "var(--tx)",
                        fontWeight: 700,
                        borderBottom: "2px solid var(--ac)",
                      }
                    : { color: "var(--mu)", fontWeight: 600 }
                }
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>Paper lookup</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "upload"}
                onClick={() => {
                  setTab("upload");
                  setError(null);
                }}
                className="h-full inline-flex items-center justify-center gap-2 text-[13px] transition-colors"
                style={
                  tab === "upload"
                    ? {
                        backgroundColor: "var(--acs)",
                        color: "var(--tx)",
                        fontWeight: 700,
                        borderBottom: "2px solid var(--ac)",
                      }
                    : { color: "var(--mu)", fontWeight: 600 }
                }
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Upload PDF or .bib</span>
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3.5">
              {tab === "paper" ? (
                <form onSubmit={handlePaperSubmit} className="flex flex-col gap-3">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <label htmlFor="paper-query-input" className="sr-only">
                      DOI, arXiv ID, or paper title
                    </label>
                    <input
                      id="paper-query-input"
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      disabled={running}
                      placeholder="Paste DOI (10.1038/nature04533), arXiv ID (2307.12008), or paper title…"
                      className="flex-1 h-[48px] rounded-[10px] border border-bd bg-bg px-3.5 text-[14px] text-tx placeholder:text-mu focus:border-ac"
                    />

                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Maximum citation hops"
                        value={maxHops}
                        onChange={(e) =>
                          setMaxHops(Number(e.target.value) as 2 | 3)
                        }
                        disabled={running}
                        className="h-[48px] rounded-[10px] border border-bd bg-sf2 px-3 font-mono text-[12.5px] font-medium text-tx"
                      >
                        <option value={2}>2 hops</option>
                        <option value={3}>3 hops</option>
                      </select>

                      <button
                        type="submit"
                        disabled={running || query.trim().length < 2}
                        className="h-[48px] rounded-[10px] bg-ac px-5 inline-flex items-center justify-center gap-2 text-[13.5px] font-semibold text-onac hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap"
                      >
                        {running ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{running ? "Tracing…" : "Trace contagion"}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span className="text-mu font-medium mr-1">Quick-fill:</span>
                    {QUICK_EXAMPLES.map((ex) => (
                      <button
                        key={ex.query}
                        type="button"
                        disabled={running}
                        onClick={() => setQuery(ex.query)}
                        className="rounded-full border border-bd bg-sf2 px-2.5 py-1 font-medium text-tx hover:border-mu transition-colors"
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>
                </form>
              ) : (
                <form onSubmit={handleUploadSubmit} className="flex flex-col gap-3">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-[10px] border border-dashed px-4 py-6 text-center cursor-pointer transition-colors flex flex-col items-center gap-2"
                    style={{
                      borderColor: dragActive ? "var(--ac)" : "var(--bd)",
                      backgroundColor: dragActive ? "var(--acs)" : "var(--bg)",
                    }}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.bib,.bibtex"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setSelectedFile(f);
                      }}
                    />
                    <FileText className="h-6 w-6 text-mu" aria-hidden="true" />
                    {selectedFile ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-[13px] font-semibold text-tx">
                          {selectedFile.name}
                        </span>
                        <span className="font-mono text-[11.5px] text-mu">
                          {(selectedFile.size / 1024).toFixed(1)} KB · click to change
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[13.5px] font-semibold text-tx">
                          Drop a draft manuscript (.pdf) or BibTeX (.bib) file
                        </span>
                        <span className="text-[12px] text-mu">
                          Checks direct citations plus 2-hop upstream ancestors · max 10 MB
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={running}
                      onClick={handleTrySampleBib}
                      className="text-[12.5px] font-semibold hover:underline"
                      style={{ color: "var(--hlT)" }}
                    >
                      Try sample bibliography (.bib) →
                    </button>

                    <button
                      type="submit"
                      disabled={running || !selectedFile}
                      className="h-[44px] rounded-[10px] bg-ac px-5 inline-flex items-center gap-2 text-[13px] font-semibold text-onac hover:opacity-90 disabled:opacity-50 transition-opacity"
                    >
                      {running ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>{running ? "Auditing…" : "Audit references"}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Live SSE Progress Stepper (ui.md §5.7) */}
              {running && (
                <div className="rounded-[10px] border border-bd bg-bg p-3.5 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                      Live Audit Pipeline
                    </span>
                    {stageDetail && (
                      <span className="font-mono text-[11px] text-mu truncate max-w-[380px]">
                        {stageDetail}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {PIPELINE_STEPS.map((s) => {
                      const done = currentStep > s.step;
                      const active = currentStep === s.step;
                      return (
                        <div
                          key={s.step}
                          className="rounded-[8px] border border-bd bg-sf px-3 py-2 flex items-center gap-2 text-[12px]"
                        >
                          {done ? (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0"
                              style={{ color: "var(--ver)" }}
                              aria-hidden="true"
                            />
                          ) : active ? (
                            <Loader2
                              className="h-4 w-4 shrink-0 animate-spin"
                              style={{ color: "var(--hl)" }}
                              aria-hidden="true"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="h-2.5 w-2.5 rounded-full bg-sf2 border border-bd shrink-0 mx-0.5"
                            />
                          )}
                          <span
                            className="truncate"
                            style={{
                              color: done || active ? "var(--tx)" : "var(--mu)",
                              fontWeight: active ? 600 : 500,
                            }}
                          >
                            {s.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-[10px] border px-3.5 py-2.5 text-[12.5px] font-medium"
                  style={{
                    backgroundColor: "var(--compS)",
                    borderColor: "var(--comp)",
                    color: "var(--compT)",
                  }}
                >
                  {error}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 4-Up Famous Controversy Showcase Grid (ui.md §5.7) */}
        <section className="flex flex-col gap-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                Pre-Seeded Real-World Showcases · Instant Load
              </h2>
            </div>
            <span className="font-mono text-[11px] text-mu">
              OpenAlex + Retraction Watch + EpiGNN
            </span>
          </div>

          {loadingShowcases ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-[196px] rounded-[12px] border border-bd bg-sf p-4 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {showcases.map((item, idx) => {
                const vars = TIER_CSS_VARS[item.tier];
                return (
                  <Link
                    key={item.audit_id}
                    href={`/audit/${encodeURIComponent(item.audit_id)}`}
                    style={{ animationDelay: `${idx * 55}ms` }}
                    className="epicite-fade-up group rounded-[12px] border border-bd bg-sf p-4 flex flex-col justify-between gap-4 hover:-translate-y-0.5 hover:border-mu transition-[transform,border-color] duration-200"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex flex-col gap-1">
                        <span className="font-mono text-[11px] font-medium text-mu whitespace-nowrap truncate">
                          {item.year ?? "—"} · {item.status_label}
                        </span>
                        <h3 className="font-serif text-[17px] font-semibold leading-snug text-tx group-hover:underline">
                          {item.title}
                        </h3>
                      </div>
                      <IntegrityGauge
                        score={item.integrity_score}
                        size={46}
                        strokeWidth={5}
                        animateOnMount
                      />
                    </div>

                    <p className="text-[12px] leading-relaxed text-mu line-clamp-2">
                      {item.subtitle}
                    </p>

                    <div className="flex flex-col gap-2.5">
                      {/* Mini contagion gradient strip */}
                      <div
                        aria-hidden="true"
                        className="h-1.5 w-full rounded-full bg-sf2 overflow-hidden flex gap-0.5"
                      >
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(12, Math.round(item.integrity_score))}%`,
                            backgroundColor: vars.ink,
                          }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <TierPill tier={item.tier} size="sm" />
                        <span className="font-mono text-[10.5px] text-mu whitespace-nowrap shrink-0 tabular-nums">
                          {item.node_count}n ·{" "}
                          {item.retracted_ancestors > 0
                            ? `${item.retracted_ancestors} ret.`
                            : `${item.contradicting_edges} contr.`}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Compact 3-Step "How EpiCite Works" Strip */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5 border-t border-bd pt-6 pb-4">
          {[
            {
              icon: GitBranch,
              step: "01 · Multi-Hop Crawl",
              title: "OpenAlex + Retraction Watch",
              body: "Batch-fetches up to 3 hops of upstream dependencies or downstream blast radius, matching every DOI against 64,752 indexed retractions in under 1 ms.",
            },
            {
              icon: Cpu,
              step: "02 · Pure-PyTorch Engine",
              title: "DeBERTa NLI + 3-Layer EpiGNN",
              body: "Scores citation edges into Supports, Contradicts, or Neutral, then propagates epistemic decay across 3 learned Graph Attention layers (0.887 held-out ROC-AUC).",
            },
            {
              icon: Sparkles,
              step: "03 · Counterfactual & Grounded",
              title: "What-If Simulator + Gemini Brief",
              body: "Toggle any paper retracted for live <100 ms GNN recalculation, scrub Hop 0–3 playback, and export a strictly DOI-grounded Forensic Audit Brief.",
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.step}
                className="rounded-[12px] border border-bd bg-sf p-4 flex flex-col gap-2"
              >
                <div className="flex items-center gap-2 text-mu">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em]">
                    {card.step}
                  </span>
                </div>
                <h3 className="font-serif text-[17px] font-semibold text-tx">
                  {card.title}
                </h3>
                <p className="text-[12.5px] leading-relaxed text-mu">
                  {card.body}
                </p>
              </div>
            );
          })}
        </section>
      </main>

      <ModelCardModal
        open={modelCardOpen}
        onClose={() => setModelCardOpen(false)}
      />
    </div>
  );
}
