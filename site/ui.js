// Small helpers shared by the pages.

export const $ = (id) => document.getElementById(id);

export function element(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** 2.1 becomes "2h 6m". */
export function formatDuration(hours) {
  const minutes = Math.round(hours * 60);
  const parts = [];
  if (minutes >= 60) parts.push(`${Math.floor(minutes / 60)}h`);
  if (minutes % 60 || !minutes) parts.push(`${minutes % 60}m`);
  return parts.join(" ");
}

/** Where a season's status is saved, next to the statuses of whole titles. */
export const seasonKey = (title, index) => `${title.id}-season-${index + 1}`;

/**
 * How far a person got with a title, from their saved statuses. "seasonsDone" says for each season whether it is
 * watched, and is empty for titles that can only be marked as a whole. "percent" is for drawing.
 */
export function progress(title, statuses) {
  const saved = statuses[title.id] ?? "Not watched";
  const lengths = title.seasonMinutes ?? [];
  const seasonsDone = lengths.map((_, index) => saved === "Watched" || statuses[seasonKey(title, index)] === "Watched");
  const skipped = saved === "Skipped"; // Its watched seasons are remembered for when it is brought back.
  const finished = saved === "Watched" || (!skipped && seasonsDone.length > 0 && seasonsDone.every(Boolean));
  const status = finished ? "Watched" : !skipped && seasonsDone.includes(true) ? "In progress" : saved;
  const hours = finished ? title.runtime : lengths.reduce((sum, minutes, index) => sum + (seasonsDone[index] ? minutes : 0), 0) / 60;
  // Started but nothing finished: drawn as halfway through the film or the first season.
  const reached = status === "In progress" && !hours ? (lengths.length ? lengths[0] / 60 : title.runtime) / 2 : hours;
  return { status, seasonsDone, hours, percent: Math.round((reached / title.runtime) * 100) };
}

/** "In progress, 1 of 3 seasons". */
export function describeProgress({ status, seasonsDone }) {
  const done = seasonsDone.filter(Boolean).length;
  return status === "In progress" && done ? `${status}, ${done} of ${seasonsDone.length} seasons` : status;
}

export const isSkipped = ({ status }) => status === "Skipped";

/** Adds up progress: how many titles are finished, and their hours, including single seasons. Skipped ones are left out. */
export function sumProgress(each) {
  const wanted = each.filter((one) => !isSkipped(one));
  return {
    count: wanted.length,
    watched: wanted.filter(({ status }) => status === "Watched").length,
    hours: wanted.reduce((sum, { hours }) => sum + (hours ?? 0), 0),
  };
}

/** Adds up how far a person got with a group of titles, from their saved statuses. */
export const measure = (group, statuses) => sumProgress(group.map((title) => progress(title, statuses)));

/** Puts progress on an element, for style.css to draw. */
export function showProgress(node, { status, percent }) {
  node.dataset.status = status;
  node.style.setProperty("--done", `${percent}%`);
  return node;
}

/** The categories of some titles, in the order they first appear. */
export const collectionsOf = (titles) => [...new Set(titles.map((title) => title.collection))];

// Parts of the tables that show watched amounts.
export const columnHeading = (textContent, className = "") => element("th", { scope: "col", textContent, className });
export const amountCell = (text, detail) =>
  element("td", { className: "amount" }, text, element("span", { textContent: detail }));

let toastTimer;
export function toast(message, undo) {
  $("toast-text").textContent = message;
  $("toast-undo").hidden = !undo;
  $("toast-undo").onclick = () => {
    undo();
    hideToast();
  };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 6000);
}

export function hideToast() {
  $("toast-text").textContent = "";
  $("toast-undo").hidden = true;
}

/** Opens a popover just under its button, inside the right edge of the page. */
export function placePopover(popover, button) {
  popover.addEventListener("beforetoggle", (event) => {
    if (event.newState !== "open") return;
    const box = button.getBoundingClientRect();
    const page = document.documentElement.clientWidth;
    popover.style.top = `${box.bottom + window.scrollY + 8}px`;
    popover.style.right = `${Math.max(16, Math.min(page - box.right, page - 16 - Math.min(380, page - 32)))}px`;
  });
}
