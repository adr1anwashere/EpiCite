"use client";

import { useEffect, useState } from "react";
import { Cpu, Database, Layers, X } from "lucide-react";

import { fetchModelCard } from "@/lib/api";
import type { ModelCardResponse } from "@/lib/types";

interface ModelCardModalProps {
  open: boolean;
  onClose: () => void;
}

export function ModelCardModal({ open, onClose }: ModelCardModalProps) {
  const [card, setCard] = useState<ModelCardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = open && !card && !error;

  useEffect(() => {
    if (!open || card) return;
    let active = true;
    fetchModelCard()
      .then((data) => {
        if (active) setCard(data);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load PyTorch Model Card.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [open, card]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-card-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
      style={{ backgroundColor: "color-mix(in srgb, var(--bg) 60%, transparent)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[720px] max-h-[88vh] overflow-y-auto rounded-[14px] border border-bd bg-sf p-6 flex flex-col gap-5"
        style={{ boxShadow: "var(--modal-shadow)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-bd pb-4">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
              Pure-PyTorch Model Card · Reproducible Evaluation
            </span>
            <h2
              id="model-card-title"
              className="font-serif text-[24px] font-semibold text-tx leading-tight"
            >
              {card?.model_name ?? "EpiGNN v1.0"}
            </h2>
            <p className="text-[13px] text-mu">
              {card?.architecture ??
                "Pure-PyTorch 3-Layer Edge-Conditioned Graph Attention Contagion Network"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model card"
            className="h-9 w-9 shrink-0 rounded-[9px] border border-bd bg-sf flex items-center justify-center text-mu hover:border-mu hover:text-tx transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {loading && (
          <div className="flex flex-col gap-3 py-6">
            <div className="h-16 rounded-[10px] bg-sf2 animate-pulse" />
            <div className="h-32 rounded-[10px] bg-sf2 animate-pulse" />
          </div>
        )}

        {error && (
          <div
            className="rounded-[10px] border p-4 text-[13px]"
            style={{
              backgroundColor: "var(--compS)",
              borderColor: "var(--comp)",
              color: "var(--compT)",
            }}
          >
            {error}
          </div>
        )}

        {card && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { label: "Held-Out ROC-AUC", value: card.metrics.roc_auc.toFixed(4) },
                { label: "Held-Out F1", value: card.metrics.f1.toFixed(4) },
                { label: "Calibration MAE", value: card.metrics.mae.toFixed(4) },
                {
                  label: "Monotonicity",
                  value: `${(card.metrics.monotonicity_rate * 100).toFixed(1)}%`,
                },
                {
                  label: "CPU (45 nodes)",
                  value: `${card.metrics.cpu_inference_ms.toFixed(2)} ms`,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-[10px] border border-bd bg-sf2 px-3 py-2.5 flex flex-col gap-1"
                >
                  <span className="text-[11px] font-medium text-mu leading-tight">
                    {stat.label}
                  </span>
                  <span
                    className="font-mono text-[17px] font-semibold"
                    style={{ color: "var(--verT)" }}
                  >
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[12.5px]">
              <div className="rounded-[10px] border border-bd bg-sf px-3 py-2.5 flex items-center gap-2.5">
                <Layers className="h-4 w-4 text-mu shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-[11px] text-mu">Parameters</div>
                  <div className="font-mono font-semibold text-tx">
                    {card.parameters_count.toLocaleString()} (torch.nn)
                  </div>
                </div>
              </div>
              <div className="rounded-[10px] border border-bd bg-sf px-3 py-2.5 flex items-center gap-2.5">
                <Database className="h-4 w-4 text-mu shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-[11px] text-mu">Real Citation Graphs</div>
                  <div className="font-mono font-semibold text-tx">
                    {card.training_graphs} train · {card.validation_graphs} held-out
                  </div>
                </div>
              </div>
              <div className="rounded-[10px] border border-bd bg-sf px-3 py-2.5 flex items-center gap-2.5">
                <Cpu className="h-4 w-4 text-mu shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-[11px] text-mu">Serving Device</div>
                  <div className="font-mono font-semibold text-tx">
                    {card.device_inference.toUpperCase()} · pure PyTorch
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
                Held-Out Ablation Comparison (Target Retraction Label Masked)
              </h3>
              <div className="overflow-x-auto rounded-[10px] border border-bd">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-bd bg-sf2 text-[11px] font-bold uppercase tracking-[0.05em] text-mu">
                      <th className="px-3 py-2.5">Model</th>
                      <th className="px-3 py-2.5 text-right">ROC-AUC</th>
                      <th className="px-3 py-2.5 text-right">F1</th>
                      <th className="px-3 py-2.5 text-right">MAE</th>
                      <th className="px-3 py-2.5 text-right">Mono.</th>
                      <th className="px-3 py-2.5 text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {card.ablation_table.map((row) => (
                      <tr
                        key={row.model_name}
                        className="border-b border-bd last:border-b-0"
                        style={
                          row.is_winner
                            ? { backgroundColor: "var(--verS)" }
                            : undefined
                        }
                      >
                        <td className="px-3 py-2.5 font-semibold text-tx">
                          {row.model_name}
                        </td>
                        <td
                          className="px-3 py-2.5 text-right font-mono font-semibold"
                          style={{
                            color: row.is_winner ? "var(--verT)" : "var(--tx)",
                          }}
                        >
                          {row.roc_auc.toFixed(4)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {row.f1.toFixed(4)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {row.mae.toFixed(4)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {(row.monotonicity_rate * 100).toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-mu">
                          {row.inference_ms.toFixed(2)} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 text-[12px] text-mu">
              <span className="text-[11px] font-bold uppercase tracking-[0.08em]">
                Training &amp; Verification Data Sources
              </span>
              <ul className="list-disc pl-5 space-y-1">
                {card.dataset_sources.map((src) => (
                  <li key={src}>{src}</li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
