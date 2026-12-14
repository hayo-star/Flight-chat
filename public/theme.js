// Applies the saved theme before the page paints, then wires up the toggle button.
(function () {
  const KEY = "skyhelperTheme";

  function saved() {
    try { return localStorage.getItem(KEY); } catch (error) { return null; }
  }
  function save(theme) {
    try { localStorage.setItem(KEY, theme); } catch (error) { /* storage blocked: still works for this visit */ }
  }
  function preferred() {
    const choice = saved();
    if (choice === "light" || choice === "dark") return choice;
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    const button = document.getElementById("themeToggle");
    if (button) {
      button.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
      button.title = theme === "dark" ? "Light mode" : "Dark mode";
    }
  }

  apply(preferred());

  document.addEventListener("DOMContentLoaded", function () {
    apply(document.documentElement.dataset.theme);
    const button = document.getElementById("themeToggle");
    if (!button) return;
    button.addEventListener("click", function () {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      save(next);
      apply(next);
    });
  });
})();
