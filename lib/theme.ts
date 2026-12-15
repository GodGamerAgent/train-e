export const themeStorageKey = "train-e-theme";

export const restoreTheme = `try {
  const theme = localStorage.getItem(${JSON.stringify(themeStorageKey)});
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}`;
