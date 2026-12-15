import { ThemeSwitch } from "@/components/ThemeSwitch";
import { TIER_CSS_VARS, TIER_LABEL, tierOf } from "@/lib/tier";

const SAMPLE_SCORES = [6, 38, 61, 88] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen dot-grid-canvas flex flex-col">
      <header className="h-[68px] border-b border-bd bg-sf px-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="shrink-0"
          >
            <line
              x1="6"
              y1="12"
              x2="17"
              y2="6"
              style={{ stroke: "var(--bd)", strokeWidth: 1.8 }}
            />
            <line
              x1="6"
              y1="12"
              x2="17"
              y2="18"
              style={{ stroke: "var(--bd)", strokeWidth: 1.8 }}
            />
            <circle cx="6" cy="12" r="3.2" style={{ fill: "var(--comp)" }} />
            <circle cx="17" cy="6" r="3.2" style={{ fill: "var(--cont)" }} />
            <circle cx="17" cy="18" r="3.2" style={{ fill: "var(--ver)" }} />
          </svg>
          <span className="font-serif text-[23px] font-semibold tracking-[-0.01em] text-tx">
            EpiCite
          </span>
        </div>

        <ThemeSwitch />
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <section className="w-full max-w-[680px] rounded-[12px] border border-bd bg-sf p-6 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
              Phase 0 · Foundation Ready
            </p>
            <h1 className="font-serif text-[36px] font-semibold leading-tight text-tx">
              See the hidden blast radius of retracted science.
            </h1>
            <p className="text-[14px] text-mu leading-relaxed">
              Archival Paper &amp; Oxford Slate design tokens, Newsreader / Inter / IBM Plex Mono
              typography, and shared EpiCite API contracts are initialized.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {SAMPLE_SCORES.map((score) => {
              const tier = tierOf(score);
              const vars = TIER_CSS_VARS[tier];
              return (
                <span
                  key={score}
                  className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] font-semibold"
                  style={{
                    backgroundColor: vars.soft,
                    color: vars.text,
                    border: `1px solid ${vars.ink}`,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: "currentColor" }}
                  />
                  <span>{TIER_LABEL[tier]}</span>
                  <span className="font-mono font-semibold">{score}</span>
                </span>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
