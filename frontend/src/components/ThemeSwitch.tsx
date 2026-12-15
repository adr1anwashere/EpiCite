"use client";

import { useSyncExternalStore } from "react";

type Theme = "light" | "dark";

function subscribeTheme(onStoreChange: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

function getThemeSnapshot(): Theme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light";
}

function getServerThemeSnapshot(): Theme {
  return "light";
}

export function ThemeSwitch() {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  const applyTheme = (next: Theme) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("epicite-theme", next);
    } catch {
      // Ignore storage errors in restricted browsing contexts.
    }
  };

  return (
    <div
      role="group"
      aria-label="Color theme"
      className="inline-flex items-center rounded-[10px] border border-bd bg-sf2 p-[3px] text-[12.5px] font-semibold"
    >
      <button
        type="button"
        onClick={() => applyTheme("light")}
        aria-pressed={theme === "light"}
        className={`h-[30px] rounded-[7px] px-3 transition-colors ${
          theme === "light"
            ? "bg-ac text-onac"
            : "bg-transparent text-mu hover:text-tx"
        }`}
      >
        Light
      </button>
      <button
        type="button"
        onClick={() => applyTheme("dark")}
        aria-pressed={theme === "dark"}
        className={`h-[30px] rounded-[7px] px-3 transition-colors ${
          theme === "dark"
            ? "bg-ac text-onac"
            : "bg-transparent text-mu hover:text-tx"
        }`}
      >
        Dark
      </button>
    </div>
  );
}
