"use client";

import { useSyncExternalStore } from "react";
import { themeStorageKey } from "@/lib/theme";
import { Button } from "./ui";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function lightMode() {
  return document.documentElement.dataset.theme === "light";
}

function serverLightMode() {
  return false;
}

export function ThemeToggle() {
  const light = useSyncExternalStore(subscribe, lightMode, serverLightMode);

  function toggleTheme() {
    const theme = light ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(themeStorageKey, theme);
    } catch {
      // The current page can still switch themes when storage is unavailable.
    }
  }

  return (
    <Button
      className="theme-toggle"
      variant="quiet"
      aria-label="Light mode"
      aria-pressed={light}
      title={light ? "Switch to dark mode" : "Switch to light mode"}
      onClick={toggleTheme}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        aria-hidden="true"
      >
        {light ? (
          <path d="M20.8 15A8.9 8.9 0 0 1 9 3.2 9 9 0 1 0 20.8 15Z" />
        ) : (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" />
          </>
        )}
      </svg>
    </Button>
  );
}
