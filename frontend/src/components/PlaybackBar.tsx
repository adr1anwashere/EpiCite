"use client";

import type { KeyboardEvent } from "react";
import { Pause, Play } from "lucide-react";

import type { SimulationResponse } from "@/lib/types";

interface PlaybackBarProps {
  playbackHop: number; // 0..3
  isPlaying: boolean;
  onTogglePlay: () => void;
  onChangeHop: (hop: number) => void;
  simulation: SimulationResponse | null;
  onResetSimulation: () => void;
}

const HOPS = [0, 1, 2, 3] as const;

export function PlaybackBar({
  playbackHop,
  isPlaying,
  onTogglePlay,
  onChangeHop,
  simulation,
  onResetSimulation,
}: PlaybackBarProps) {
  const simActive = Boolean(
    simulation && simulation.toggled_retracted_ids.length > 0,
  );

  const handleSliderKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChangeHop(Math.min(3, playbackHop + 1));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChangeHop(Math.max(0, playbackHop - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      onChangeHop(0);
    } else if (e.key === "End") {
      e.preventDefault();
      onChangeHop(3);
    }
  };

  return (
    <footer className="no-print min-h-[76px] border-t border-bd bg-sf px-5 py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-5">
      {/* Left: Play/Pause + GNN Hop Playback 4-stop stepper (ui.md §5.6) */}
      <div className="flex items-center gap-4 shrink-0">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Pause GNN hop playback" : "Play GNN hop playback"}
          className="h-[44px] w-[44px] shrink-0 rounded-full bg-ac text-onac flex items-center justify-center hover:opacity-90 transition-opacity"
        >
          {isPlaying ? (
            <Pause className="h-[18px] w-[18px]" aria-hidden="true" />
          ) : (
            <Play className="h-[18px] w-[18px] ml-0.5" aria-hidden="true" />
          )}
        </button>

        <div className="w-[260px] sm:w-[340px] flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
              GNN Hop Playback
            </span>
            <span className="font-mono text-[11px] font-medium text-mu">
              Layer {playbackHop} / 3
            </span>
          </div>

          <div
            role="slider"
            tabIndex={0}
            aria-label="GNN contagion hop layer"
            aria-valuemin={0}
            aria-valuemax={3}
            aria-valuenow={playbackHop}
            aria-valuetext={`Hop ${playbackHop}`}
            onKeyDown={handleSliderKeyDown}
            className="relative flex items-center justify-between py-1 select-none"
          >
            {/* Background track */}
            <div
              aria-hidden="true"
              className="absolute left-2.5 right-2.5 top-1/2 -translate-y-1/2 h-[4px] rounded-full bg-sf2"
            />
            {/* Filled active track */}
            <div
              aria-hidden="true"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 h-[4px] rounded-full bg-ac transition-all duration-300"
              style={{
                width: `calc((100% - 20px) * ${playbackHop / 3})`,
              }}
            />

            {HOPS.map((hop) => {
              const reached = hop <= playbackHop;
              const isCurrent = hop === playbackHop;
              return (
                <button
                  key={hop}
                  type="button"
                  onClick={() => onChangeHop(hop)}
                  aria-label={`Jump to Hop ${hop}`}
                  className="relative z-10 h-[22px] w-[22px] rounded-full transition-all flex items-center justify-center"
                  style={
                    isCurrent
                      ? {
                          backgroundColor: "var(--sf)",
                          border: "4px solid var(--ac)",
                        }
                      : reached
                        ? {
                            backgroundColor: "var(--ac)",
                            border: "2px solid var(--ac)",
                          }
                        : {
                            backgroundColor: "var(--sf)",
                            border: "2px solid var(--bd)",
                          }
                  }
                />
              );
            })}
          </div>

          <div className="flex items-center justify-between font-sans text-[11px] font-medium text-mu">
            {HOPS.map((hop) => (
              <span
                key={hop}
                style={
                  hop === playbackHop
                    ? { color: "var(--tx)", fontWeight: 600 }
                    : undefined
                }
              >
                Hop {hop}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Middle: What-If Simulation summary (ui.md §5.6) */}
      <div className="flex-1 min-w-[240px] flex flex-col gap-0.5">
        <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
          What-If Simulation
        </span>
        {simActive && simulation ? (
          <p className="text-[13px] leading-snug text-tx">
            If simulated papers were retracted:{" "}
            <span
              className="font-mono font-semibold"
              style={{ color: "var(--compT)" }}
            >
              {simulation.affected_count_over_25}
            </span>{" "}
            downstream papers lose &gt; 25 integrity points{" "}
            <span className="font-mono text-[12px] text-mu">
              ({simulation.affected_count_total} impacted · avg −
              {simulation.average_drop} pts · {simulation.inference_ms} ms CPU)
            </span>
          </p>
        ) : (
          <p className="text-[13px] leading-snug text-mu">
            No simulation active. Tip: click any node, then toggle Simulate retraction.
          </p>
        )}
      </div>

      {/* Right: Reset simulation button */}
      <button
        type="button"
        disabled={!simActive}
        onClick={onResetSimulation}
        className={`h-[36px] shrink-0 rounded-[9px] border border-bd px-3.5 text-[12.5px] font-semibold transition-colors ${
          simActive
            ? "bg-sf text-tx hover:border-mu"
            : "bg-sf2 text-mu cursor-not-allowed"
        }`}
      >
        Reset simulation
      </button>
    </footer>
  );
}
