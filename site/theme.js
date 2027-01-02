// Light and dark mode. The site follows the device's setting until someone picks the other one.
// index.html applies a saved choice before the page is drawn. The colors are at the top of style.css.

const device = matchMedia("(prefers-color-scheme: dark)");
const root = document.documentElement;
const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : device.matches);

function nameButtons() {
  for (const button of document.querySelectorAll(".theme-toggle")) button.textContent = isDark() ? "Light mode" : "Dark mode";
}

function toggle() {
  const next = isDark() ? "light" : "dark";
  // Going back to what the device uses means following it again.
  const choice = next === (device.matches ? "dark" : "light") ? "" : next;
  root.dataset.theme = choice;
  nameButtons();
  try {
    if (choice) localStorage.setItem("theme", choice);
    else localStorage.removeItem("theme");
  } catch {
    // The browser blocks storage, so the choice lasts until the page is closed.
  }
}

export function startTheme() {
  for (const button of document.querySelectorAll(".theme-toggle")) button.addEventListener("click", toggle);
  device.addEventListener("change", nameButtons);
  addEventListener("storage", (event) => { // Changed in another tab.
    if (event.key !== "theme") return;
    root.dataset.theme = event.newValue ?? "";
    nameButtons();
  });
  nameButtons();
}
