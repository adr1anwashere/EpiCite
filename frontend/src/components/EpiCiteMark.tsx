import Link from "next/link";

interface EpiCiteMarkProps {
  asLink?: boolean;
}

export function EpiCiteMark({ asLink = true }: EpiCiteMarkProps) {
  const inner = (
    <span className="inline-flex items-center gap-2.5 select-none">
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
        <circle cx="6" cy="12" r="3.3" style={{ fill: "var(--comp)" }} />
        <circle cx="17" cy="6" r="3.3" style={{ fill: "var(--cont)" }} />
        <circle cx="17" cy="18" r="3.3" style={{ fill: "var(--ver)" }} />
      </svg>
      <span className="font-serif text-[23px] font-semibold leading-none tracking-[-0.01em] text-tx">
        EpiCite
      </span>
    </span>
  );

  if (!asLink) return inner;
  return (
    <Link
      href="/"
      className="inline-flex items-center rounded-[8px] focus-visible:outline-2"
      aria-label="EpiCite home"
    >
      {inner}
    </Link>
  );
}
