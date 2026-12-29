// The Users page, for admins.
import { $, collectionsOf, columnHeading, element, formatDuration, measure } from "./ui.js";

const formatDate = (date) => date?.toLocaleDateString(undefined, { dateStyle: "medium" }) ?? "";
const percent = ({ watched, count }) => (count ? Math.round((watched / count) * 100) : 0);

/** Time watched, titles watched out of the total, and a bar for the share of titles watched. */
function amount({ hours, watched, count }) {
  const bar = element("span", { className: "meter", ariaHidden: "true" });
  bar.style.setProperty("--done", `${percent({ watched, count })}%`);
  return element("div", { className: "amount" },
    element("b", { textContent: formatDuration(hours) }),
    element("span", { textContent: `${watched}/${count}` }), bar);
}

/**
 * One row per user, most hours first, showing only the total. Each row opens to show the user's hours in every
 * category of released titles, so the table stays narrow however many categories there are.
 */
export function renderUsers(users, released) {
  const names = collectionsOf(released);
  const rows = users
    .map((person) => ({
      ...person,
      total: measure(released, person.statuses),
      categories: names.map((name) => measure(released.filter((title) => title.collection === name), person.statuses)),
    }))
    .sort((a, b) => b.total.hours - a.total.hours || a.name.localeCompare(b.name));
  $("admin-summary").textContent = `${rows.length} ${rows.length === 1 ? "user" : "users"}`;

  $("users").replaceChildren(
    element("thead", {}, element("tr", {}, columnHeading("User"), columnHeading("Watched", "total"),
      columnHeading("Joined", "date"), columnHeading("Last update", "date"))),
    ...rows.map((person, index) => {
      const id = `user-categories-${index}`;
      const toggle = element("button", { className: "user-toggle", ariaExpanded: "false" },
        element("span", { className: "user-name", textContent: person.name }),
        element("span", { className: "user-email", textContent: person.email }));
      toggle.setAttribute("aria-controls", id);
      const details = element("tr", { id, className: "user-categories", hidden: true },
        element("td", { colSpan: 4 }, element("ul", {}, ...names.map((name, i) =>
          element("li", {}, element("h4", { textContent: name }), amount(person.categories[i]))))));
      toggle.addEventListener("click", () => {
        const open = toggle.ariaExpanded !== "true";
        toggle.ariaExpanded = String(open);
        details.hidden = !open;
      });
      // A body per user keeps the row and its details together.
      return element("tbody", {},
        element("tr", {},
          element("th", { scope: "row" }, toggle),
          element("td", { className: "total" }, amount(person.total)),
          element("td", { className: "date", textContent: formatDate(person.joined) }),
          element("td", { className: "date", textContent: formatDate(person.updated) })),
        details);
    }));
}
