// Starts the site, switches between pages, and runs the dashboard and the list page.
import { renderUsers } from "./admin.js";
import { openPasswordDialog, resetLogin, showLogin } from "./auth.js";
import * as backend from "./backend.js";
import { refreshFriends, startFriends, stopFriends } from "./friends.js";
import { startTheme } from "./theme.js";
import {
  $, collectionsOf, describeProgress, element, formatDuration, hideToast, isSkipped, placePopover, progress,
  seasonKey, showProgress, sumProgress, toast,
} from "./ui.js";

const ANNOUNCED = "Announced"; // Not out yet: shown with a release date, left out of totals.
const isReleased = (title) => title.collection !== ANNOUNCED;
const dateOf = (title) => (isReleased(title) ? title.year : title.release);

// Label, value to sort by, and direction. The catalog is loaded oldest first.
const SORTS = {
  "year-asc": ["Oldest first", dateOf, 1],
  "year-desc": ["Newest first", dateOf, -1],
  "name-asc": ["Name A to Z", (title) => title.title, 1],
  "name-desc": ["Name Z to A", (title) => title.title, -1],
  "length-asc": ["Shortest first", (title) => title.runtime, 1],
  "length-desc": ["Longest first", (title) => title.runtime, -1],
};

// Each list has a catalog, a banner on the dashboard linking to #id, and its own address. They share the list page.
// The name goes in the tab's title. The colors are the tab icon's, and match the banner in style.css.
const LISTS = [
  { id: "marvel", name: "Marvel", catalog: "marvel_catalog.json", color: "#c8102e", tick: "#fff" },
  { id: "star-wars", name: "Star Wars", catalog: "star_wars_catalog.json", color: "#15171c", tick: "#ffc72c" },
  { id: "dc", name: "DC", catalog: "dc_catalog.json", color: "#0a5bd3", tick: "#fff" },
];
const findList = (id) => LISTS.find((list) => list.id === id);

let current = null; // The list on the list page.
let titles = []; // Titles of the current list.
let released = []; // The ones that are out.
let allReleased = []; // Titles that are out, from every list.
let user = null;
let guest = false; // Looking at the lists without logging in. Nothing is tracked, and Firestore is not used.
let stopWatching = () => {};
let collection = ""; // Selected tab. Empty means all.
let status = ""; // Selected status filter. Empty means any.
let updateHeads = []; // Each updates the buttons that skip a category on the list page.

// ---------- Catalog ----------

/** Loads one file from catalogs. Categories keep their order in the file; titles inside each are sorted by year. */
async function loadCatalog(file) {
  const response = await fetch(`catalogs/${file}`);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const entries = await response.json();
  const order = collectionsOf(entries);
  return entries
    .map((entry) => ({
      ...entry,
      release: entry.release ?? null,
      runtime: entry.minutes ? entry.minutes / 60 : null,
    }))
    .map((title) => Object.assign(title, isReleased(title) ? progress(title, {}) : { status: null }))
    .sort((a, b) => order.indexOf(a.collection) - order.indexOf(b.collection) || (a.year ?? 0) - (b.year ?? 0));
}

// ---------- Saving ----------

function applyStatuses(statuses) {
  let changed = false;
  for (const title of allReleased) {
    const next = progress(title, statuses);
    if (title.status === next.status && String(title.seasonsDone) === String(next.seasonsDone)) continue;
    Object.assign(title, next);
    // Rows are updated in place: they stay put even if they no longer match the status filter.
    if (title.row) updateRow(title);
    changed = true;
  }
  return changed;
}

/** Seasons are only saved one by one while a show is watched in part, or was when it was skipped. */
function toStatuses({ title, value, seasonsDone = [] }) {
  const partial = value === "In progress" || value === "Skipped";
  const statuses = { [title.id]: value };
  for (const index of title.seasonsDone.keys()) {
    statuses[seasonKey(title, index)] = partial && seasonsDone[index] ? "Watched" : "Not watched";
  }
  return statuses;
}

/** Saves one or more changes: [{ title, value, seasonsDone }]. */
function saveChanges(changes) {
  const what = changes.length === 1 ? `${changes[0].title.title} was` : `${changes.length} titles were`;
  backend.saveStatuses(user.uid, Object.assign({}, ...changes.map(toStatuses)))
    .catch((error) => toast(`${what} not saved. ${backend.describeError(error)}`));
}

// ---------- Logging in and out ----------

/** Turns guest mode on or off. It lasts until the browser tab is closed, so refreshing keeps it. */
function setGuest(value) {
  guest = value;
  $("tracker").classList.toggle("guest", value);
  if (value) sessionStorage.setItem("guest", "yes");
  else sessionStorage.removeItem("guest");
}

function closeTracker(message) {
  stopWatching();
  stopFriends();
  user = null;
  setGuest(false);
  $("list").replaceChildren();
  hideToast();
  $("tracker").hidden = true;
  history.replaceState(null, "", location.pathname + location.search); // The next login starts at the dashboard.
  labelTab("Log in");
  showLogin(message);
}

function openTracker(profile) {
  stopWatching();
  user = profile;
  setGuest(false);
  resetLogin();
  resetView();
  $("username").textContent = user.name;
  $("open-password").hidden = !user.hasPassword;
  $("open-admin").hidden = !user.isAdmin;
  openAddress();

  let first = true;
  stopWatching = backend.watchList(user.uid, ({ statuses }) => {
    const changed = applyStatuses(statuses);
    if (first) {
      first = false;
      $("auth").hidden = true;
      $("tracker").hidden = false;
      render();
      startFriends(user, allReleased, statuses, showView);
    } else if (changed) {
      renderProgress();
      refreshFriends(statuses);
    }
  }, (error) => closeTracker(backend.describeError(error)));
}

/** Opens the dashboard and the lists for someone who is not logged in. */
function openGuest() {
  setGuest(true);
  resetLogin();
  resetView();
  applyStatuses({}); // Someone may have logged out just before.
  openAddress();
  render();
  $("auth").hidden = true;
  $("tracker").hidden = false;
}

$("auth-guest").onclick = () => {
  openGuest();
  scrollTo(0, 0);
};
$("guest-login").onclick = () => closeTracker();
$("open-password").onclick = () => openPasswordDialog(user.email);
$("logout").onclick = () => backend.logOut().catch((error) => toast(backend.describeError(error)));

// ---------- Pages ----------

const PAGES = ["dashboard", "list-page", "friends", "compare", "admin"];
const PAGE_NAMES = { dashboard: "Dashboard", friends: "Friends", compare: "Compare", admin: "All users" };

/** Sets the browser tab's title, and its icon: a tick in the list's colors, or icon.svg on pages that aren't a list. */
function labelTab(name, list) {
  document.title = `${name} | Watchlist Marathon`;
  $("tab-icon").href = list ? `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="${list.color}"/>`
    + `<path d="M8 17l6 6 11-14" fill="none" stroke="${list.tick}" stroke-width="4"/></svg>`)}` : "icon.svg";
}

/** Shows a list, by its id, or another page from PAGES, and puts it in the address, so refreshing and the back button work. */
function showView(name) {
  const moved = location.hash !== `#${name}`;
  if (moved) history.pushState(null, "", `#${name}`); // Before the title changes, or the last page gets the new title in the history.
  displayView(name);
  if (moved) scrollTo(0, 0);
}

function displayView(name) {
  const list = findList(name);
  const page = list ? "list-page" : name;
  if (list && list !== current) openList(list);
  for (const id of PAGES) $(id).hidden = id !== page;
  $("categories").hidden = !list;
  labelTab(list?.name ?? PAGE_NAMES[name], list);
  if (["dashboard", "list-page", "friends"].includes(page)) $(page).prepend($("verify"));
  $("open-dashboard").ariaCurrent = name === "dashboard" ? "page" : null;
  $("open-friends").ariaCurrent = name === "friends" || name === "compare" ? "page" : null;
}

/** Shows the page in the address. Comparing and the user list need data first, so they open the page before them. */
function openAddress() {
  if (!user && !guest) return;
  const name = location.hash.slice(1);
  const friendsPage = user && { friends: "friends", compare: "friends" }[name];
  displayView(findList(name)?.id ?? friendsPage ?? "dashboard");
}

addEventListener("popstate", openAddress);
for (const { id } of LISTS) {
  $(`${id}-banner`).onclick = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return; // Opens in a new tab or window.
    event.preventDefault();
    showView(id);
  };
}
$("open-dashboard").onclick = () => showView("dashboard");
$("open-friends").onclick = () => showView("friends");
placePopover($("menu"), $("open-menu"));
$("open-admin").onclick = async () => {
  try {
    renderUsers(await backend.listUsers(), allReleased);
    showView("admin");
  } catch (error) {
    toast(backend.describeError(error));
  }
};
$("menu").onclick = () => $("menu").hidePopover();

// ---------- Dashboard ----------

/** Each banner shows how far the user is, with one square per title that isn't skipped. Guests see how much there is to watch. */
function renderBanner({ id, titles }) {
  const group = titles.filter(isReleased);
  const total = sumProgress(group);
  $(`${id}-total`).textContent = guest
    ? `${total.count} titles, ${formatDuration(group.reduce((hours, title) => hours + title.runtime, 0))}`
    : total.count ? `${total.watched} of ${total.count} watched, ${formatDuration(total.hours)}` : "All skipped";
  $(`${id}-squares`).replaceChildren(...group.filter((title) => !isSkipped(title)).map((title) => showProgress(element("i"), title)));
}

// ---------- List page ----------

/** Puts another list on the list page, without the filters of the last one. */
function openList(list) {
  current = list;
  titles = list.titles;
  released = titles.filter(isReleased);
  resetView();
  fillCompanies();
  render();
}

/** Company options, most titles first, e.g. "Marvel Studios (66)". */
function fillCompanies() {
  const counts = new Map();
  for (const name of titles.flatMap((title) => title.companies)) counts.set(name, (counts.get(name) ?? 0) + 1);
  const select = $("filter-company");
  const chosen = select.value;
  select.replaceChildren(new Option("All companies", ""), ...[...counts]
    .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
    .map(([name, count]) => new Option(`${name} (${count})`, name)));
  select.value = chosen;
}

const inTab = (title) => !collection || title.collection === collection;

function render() {
  renderTabs();
  renderProgress();
  renderList();
}

/** Everything that changes when a title is marked, apart from the title's own row. */
function renderProgress() {
  LISTS.forEach(renderBanner);
  updateTabs();
  renderHeadline();
  renderNext();
  renderStatuses();
  for (const update of updateHeads) update();
}

function renderTabs() {
  $("tabs").replaceChildren(...["", ...collectionsOf(titles)].map((name) => element("button", {
    type: "button",
    value: name,
    onclick: (event) => {
      collection = name;
      if (name === ANNOUNCED) status = "";
      renderProgress();
      renderList();
      event.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
    },
  }, element("b", { textContent: name || "All" }), element("span"))));
}

function updateTabs() {
  for (const tab of $("tabs").children) {
    const group = tab.value ? titles.filter((title) => title.collection === tab.value) : released;
    const total = sumProgress(group);
    tab.ariaPressed = String(tab.value === collection);
    tab.lastChild.textContent = tab.value === ANNOUNCED ? `${total.count} coming`
      : guest ? `${total.count} ${total.count === 1 ? "title" : "titles"}`
      : total.count ? `${total.watched} of ${total.count}` : "All skipped";
  }
}

function renderHeadline() {
  const announced = collection === ANNOUNCED;
  const all = (announced ? titles : released).filter(inTab);
  const group = all.filter((title) => !isSkipped(title));
  const total = sumProgress(group);
  $("time").hidden = $("progress-map").hidden = announced;
  if (announced) {
    $("total-watched").textContent = total.count;
    $("total-detail").textContent = "titles on the way. You can mark them once they are out.";
    $("running-total").textContent = `${total.count} titles on the way`;
    return;
  }

  const allHours = group.reduce((hours, title) => hours + title.runtime, 0);
  $("total-watched").textContent = `${total.watched} of ${total.count}`;
  $("total-detail").textContent = "watched"
    + (total.count ? ` (${Math.round((total.watched / total.count) * 100)}%)` : "")
    + (all.length > group.length ? `, ${all.length - group.length} skipped` : "");
  $("total-time").textContent = formatDuration(total.hours);
  $("time-detail").textContent = `watched, ${formatDuration(allHours - total.hours)} to go`;
  $("running-total").textContent =
    `${collection || "All titles"}: ${total.watched} of ${total.count} watched, ${formatDuration(total.hours)}`;
  $("squares").replaceChildren(...collectionsOf(group)
    .map((name) => renderSquares(name, group.filter((title) => title.collection === name))));
}

/** One square per title, oldest first, filling each column from the top. */
function renderSquares(name, group) {
  return element("section", {},
    element("h3", {}, name, element("span", { textContent: `${sumProgress(group).watched}/${group.length}` })),
    element("div", { className: "squares" }, ...group.map((title) => showProgress(element("i", {
      title: `${title.title} (${title.year}): ${describeProgress(title)}`,
      onclick: () => showTitle(title),
    }), title))));
}

/** Scrolls to a title in the list and highlights it for a moment. Filters that hide it are cleared. */
function showTitle(title) {
  if (!title.row?.isConnected) {
    status = $("search").value = $("filter-company").value = "";
    renderStatuses();
    renderList();
  }
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  title.row.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  title.row.querySelector(".tick").focus({ preventScroll: true });
  title.row.animate([{ background: "var(--flash)" }, { background: "var(--flash)", offset: .7 }, { background: "transparent" }], 5000);
}

/** Titles already started come first, then the next ones not watched yet. */
function renderNext() {
  const hadFocus = $("next-list").contains(document.activeElement);
  const group = released.filter(inTab);
  const next = ["In progress", "Not watched"]
    .flatMap((value) => group.filter((title) => title.status === value))
    .slice(0, 3);
  $("next").hidden = next.length === 0;
  $("next-list").replaceChildren(...next.map((title) => element("li", {},
    element("b", { textContent: title.title }),
    element("span", { textContent: describeNext(title) }),
    element("button", {
      type: "button",
      className: "primary",
      textContent: "Mark watched",
      ariaLabel: `Mark ${title.title} watched`,
      onclick: () => mark(title, "Watched"),
    }))));
  if (hadFocus) $("next-list").querySelector("button")?.focus();
}

/** "In progress, 1 of 3 seasons, 2021, 4h 10m left". */
function describeNext(title) {
  const facts = [title.year, title.hours ? `${formatDuration(title.runtime - title.hours)} left` : formatDuration(title.runtime)];
  if (title.status === "In progress") facts.unshift(describeProgress(title));
  return facts.join(", ");
}

function renderStatuses() {
  const group = released.filter(inTab);
  const focused = document.activeElement?.closest("#statuses button")?.value;
  $("statuses").hidden = collection === ANNOUNCED;
  const values = ["", "Not watched", "In progress", "Watched"];
  if (status === "Skipped" || group.some(isSkipped)) values.push("Skipped");
  $("statuses").replaceChildren(...values.map((value) => element("button", {
    type: "button",
    value,
    ariaPressed: String(value === status),
    textContent: value ? `${value} ${group.filter((title) => title.status === value).length}` : "Any",
    onclick: () => {
      status = value;
      renderStatuses();
      renderList();
    },
  })));
  if (focused !== undefined) [...$("statuses").children].find((button) => button.value === focused).focus();
}

/** Sorts one category. Titles without a value, such as no release date, go last in either direction. */
function sortTitles(group) {
  const [, valueOf, direction] = SORTS[$("sort").value];
  if (group.every((title) => valueOf(title) === null)) return group; // Announced titles have no length.
  const ordered = direction < 0 ? group.toReversed() : [...group]; // Ties follow the direction too.
  return ordered.sort((a, b) => {
    const [x, y] = [valueOf(a), valueOf(b)];
    if (x === null || y === null) return (x === null) - (y === null);
    return direction * (typeof x === "string" ? x.localeCompare(y, undefined, { numeric: true }) : x - y);
  });
}

function renderList() {
  const search = $("search").value.trim().toLowerCase();
  const company = $("filter-company").value;
  const visible = titles.filter((title) =>
    inTab(title)
    && (!company || title.companies.includes(company))
    && (!status || title.status === status)
    && `${title.title} ${dateOf(title) ?? ""} ${title.companies.join(" ")}`.toLowerCase().includes(search));

  updateHeads = [];
  $("list").replaceChildren(...collectionsOf(visible).flatMap((name) => {
    const group = sortTitles(visible.filter((title) => title.collection === name));
    return [
      renderHead(name, group),
      element("ul", {}, ...group.map(renderTitle)),
    ];
  }));
  $("empty").hidden = visible.length > 0;
  $("empty-text").textContent = `Nothing matches${collection ? ` in ${collection}` : ""}.`;
}

/** A category's name, with buttons that skip or bring back the titles listed under it. Started ones are left alone. */
function renderHead(name, group) {
  const head = element("div", { className: "list-head" },
    element("h3", { textContent: name, className: collection ? "sr-only" : "" }));
  if (guest || name === ANNOUNCED) return head;

  const withStatus = (value) => group.filter((title) => title.status === value);
  const count = (each) => `${each.length} ${each.length === 1 ? "title" : "titles"}`;
  const skip = element("button", {
    type: "button",
    className: "link",
    onclick: () => {
      const each = withStatus("Not watched");
      save(each.map((title) => ({ title, value: "Skipped" })), `${name}: ${count(each)} skipped`);
    },
  });
  const restore = element("button", {
    type: "button",
    className: "link",
    onclick: () => {
      const each = withStatus("Skipped");
      save(each.map(broughtBack), `${name}: ${count(each)} back on your list`);
    },
  });
  const update = () => {
    const focused = document.activeElement;
    const [unwatched, skipped] = [withStatus("Not watched").length, withStatus("Skipped").length];
    skip.textContent = `Skip ${unwatched} not watched`;
    restore.textContent = `Bring back ${skipped} skipped`;
    skip.ariaLabel = `${skip.textContent} in ${name}`;
    restore.ariaLabel = `${restore.textContent} in ${name}`;
    skip.hidden = !unwatched;
    restore.hidden = !skipped;
    if (focused === skip && skip.hidden) restore.focus();
    if (focused === restore && restore.hidden) skip.focus();
  };
  update();
  updateHeads.push(update);
  head.append(element("div", {}, skip, restore));
  return head;
}

/** Turns "2027-12-17", "2027-10", "2027" or null into words. */
function describeRelease(release) {
  if (!release) return "No date yet";
  const [year, month, day] = release.split("-").map(Number);
  if (!month) return String(year);
  const date = new Date(year, month - 1, day ?? 1);
  return date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: day && "numeric" });
}

function describeCompanies(companies) {
  const line = element("span", { textContent: companies.slice(0, 2).join(", ") });
  if (companies.length > 2) {
    line.append(" ", element("button", {
      type: "button",
      className: "link",
      textContent: `and ${companies.length - 2} more`,
      onclick: () => (line.textContent = companies.join(", ")),
    }));
  }
  return line;
}

function describeTitle(title) {
  const facts = [title.format];
  if (isReleased(title)) facts.unshift(title.year);
  if (title.seasons) facts.push(`${title.seasons} ${title.seasons === 1 ? "season" : "seasons"}`);
  return element("div", { className: "name" },
    element("b", { textContent: title.title }),
    element("span", { textContent: facts.join(", ") }),
    describeCompanies(title.companies));
}

/** A menu that opens under a show, with a checkbox and the length of each season. Guests get no checkboxes. */
function renderSeasons(title) {
  if (guest) {
    return element("details", { className: "seasons" },
      element("summary", { textContent: "Season lengths" }),
      element("div", {}, ...title.seasonMinutes.map((minutes, index) => element("p", {}, `Season ${index + 1}`,
        element("span", { textContent: formatDuration(minutes / 60) })))));
  }
  return element("details", { className: "seasons" },
    element("summary", {}, element("span", { className: "season-count" })),
    element("div", { role: "group", ariaLabel: `Seasons of ${title.title}` },
      ...title.seasonMinutes.map((minutes, index) => element("label", {},
        element("input", { type: "checkbox", onchange: (event) => markSeason(title, index, event.target.checked) }),
        `Season ${index + 1}`,
        element("span", { textContent: formatDuration(minutes / 60) })))));
}

function markSeason(title, index, watched) {
  const seasonsDone = title.seasonsDone.with(index, watched);
  const value = seasonsDone.every(Boolean) ? "Watched" : seasonsDone.includes(true) ? "In progress" : "Not watched";
  const length = formatDuration(title.seasonMinutes[index] / 60);
  save([{ title, value, seasonsDone }],
    `${title.title} season ${index + 1}: ${watched ? `watched, ${length} added` : `back to not watched, ${length} removed`}`);
}

function renderTitle(title) {
  if (!isReleased(title)) {
    return element("li", { className: "title plain" }, describeTitle(title),
      element("span", { className: "release", textContent: describeRelease(title.release) }));
  }

  if (guest) {
    const row = element("li", { className: "title plain" }, describeTitle(title),
      element("div", { className: "duration", textContent: formatDuration(title.runtime) }));
    if (title.seasonMinutes) row.querySelector(".name").append(renderSeasons(title));
    return row; // Not kept in title.row, because there is no progress on it to update.
  }

  title.row = element("li", { className: "title" },
    element("button", {
      type: "button",
      className: "tick",
      ariaLabel: `Watched: ${title.title}`,
      onclick: () => mark(title, title.status === "Watched" ? "Not watched" : "Watched"),
    }),
    describeTitle(title),
    element("button", {
      type: "button",
      className: "skip link",
      textContent: "Skip",
      ariaLabel: `Skip ${title.title}`,
      onclick: () => save([{ title, value: "Skipped", seasonsDone: title.seasonsDone }], `${title.title}: skipped, left out of your totals`),
    }),
    element("div", { className: "duration" }, formatDuration(title.runtime), element("span")),
    element("button", {
      type: "button",
      className: "progress",
      onclick: () => {
        if (isSkipped(title)) save([broughtBack(title)], `${title.title}: back on your list`);
        else mark(title, title.status === "In progress" ? "Not watched" : "In progress");
      },
    }));
  if (title.seasonMinutes) title.row.querySelector(".name").append(renderSeasons(title));
  updateRow(title);
  return title.row;
}

function updateRow(title) {
  showProgress(title.row, title);
  title.row.querySelector(".tick").ariaPressed = String(title.status === "Watched");
  const started = title.status === "In progress";
  const skipped = isSkipped(title);
  const button = title.row.querySelector(".progress");
  button.textContent = skipped ? "Bring back" : started ? "In progress" : "Start";
  button.ariaLabel = skipped ? `Bring back ${title.title}`
    : started ? `In progress: ${title.title}. Set back to not watched` : `Start ${title.title}`;
  // The Skip button disappears, so keyboard users carry on from the one that undoes it.
  if (skipped && document.activeElement === title.row.querySelector(".skip")) button.focus();

  // Once a season is ticked, the seasons decide whether the show is in progress.
  const partial = started && title.hours > 0;
  title.row.toggleAttribute("data-partial", partial);
  title.row.querySelector(".duration span").textContent = skipped ? "Skipped"
    : partial ? `${formatDuration(title.hours)} watched` : "";
  if (!title.seasonMinutes) return;
  const done = title.seasonsDone.filter(Boolean).length;
  title.row.querySelector(".season-count").textContent = `Seasons: ${done} of ${title.seasonsDone.length} watched`;
  title.row.querySelectorAll(".seasons input").forEach((box, index) => (box.checked = title.seasonsDone[index]));
}

/** Marks a whole title. */
function mark(title, value) {
  const counted = isSkipped(title) ? 0 : title.hours;
  const messages = {
    "Watched": `${title.title}: watched, ${formatDuration(title.runtime - counted)} added`,
    "In progress": `${title.title}: in progress`,
    "Not watched": `${title.title}: back to not watched`,
  };
  save([{ title, value }], messages[value]);
}

/** The change that takes a title off the skipped ones, with the seasons watched before it was skipped. */
const broughtBack = (title) =>
  ({ title, value: title.seasonsDone.includes(true) ? "In progress" : "Not watched", seasonsDone: title.seasonsDone });

/** Saves new statuses and offers to undo them. */
function save(changes, message) {
  const previous = changes.map(({ title }) => ({ title, value: title.status, seasonsDone: title.seasonsDone }));
  saveChanges(changes);
  const offline = navigator.onLine ? "" : ". You are offline, so it will sync later";
  toast(message + offline, () => saveChanges(previous));
}

function resetView() {
  collection = status = $("search").value = $("filter-company").value = "";
}

$("search").oninput = renderList;
$("filter-company").onchange = renderList;
$("sort").append(...Object.entries(SORTS).map(([value, [label]]) => new Option(label, value)));
$("sort").value = localStorage.getItem("sort") in SORTS ? localStorage.getItem("sort") : "year-asc";
$("sort").onchange = () => {
  localStorage.setItem("sort", $("sort").value);
  renderList();
};
$("clear-filters").onclick = () => {
  resetView();
  render();
  $("search").focus();
};

// Keep the total in view while the headline is scrolled away.
new IntersectionObserver(([entry]) => {
  $("running-total").hidden = entry.isIntersecting;
}).observe($("headline"));

startTheme();

if (!backend.isConfigured) {
  closeTracker("Firebase isn't set up yet. Add the project's settings to firebase-config.js.");
} else {
  try {
    await Promise.all(LISTS.map(async (list) => (list.titles = await loadCatalog(list.catalog))));
    allReleased = LISTS.flatMap((list) => list.titles).filter(isReleased);
    openList(LISTS[0]);
    $("auth-guest").hidden = false; // Guests need nothing but the titles.
    backend.onUser((profile, error) => {
      if (profile) openTracker(profile);
      else if (!error && sessionStorage.getItem("guest")) openGuest();
      else closeTracker(error && backend.describeError(error));
    });
  } catch (error) {
    console.error(error);
    closeTracker("The list of titles could not be loaded. Refresh the page to try again.");
  }
}
