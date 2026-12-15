"use client";

export function SkipLink() {
  return (
    // biome-ignore lint/a11y/useValidAnchor: Preserve native skip-link navigation without JavaScript.
    <a
      className="skip-link"
      href="#main-content"
      onClick={(event) => {
        const main = document.getElementById("main-content");
        if (!main) return;
        // Moving focus should leave password-link fragments intact.
        event.preventDefault();
        main.focus();
      }}
    >
      Skip to content
    </a>
  );
}
