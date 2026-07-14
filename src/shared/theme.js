export function resolveTheme(theme, prefersDark = false) {
  if (theme === "dark" || theme === "light") {
    return theme;
  }

  return prefersDark ? "dark" : "light";
}

export function applyTheme(root, theme, prefersDark = getSystemPrefersDark()) {
  const resolvedTheme = resolveTheme(theme, prefersDark);
  root.dataset.theme = resolvedTheme;
  root.dataset.themePreference = theme || "system";
  return resolvedTheme;
}

export function getSystemPrefersDark() {
  return Boolean(globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
}
