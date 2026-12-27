// The Users page, for admins.
import { $, amountCell, collectionsOf, columnHeading, element, formatDuration, measure } from "./ui.js";

const formatDate = (date) => date?.toLocaleDateString(undefined, { dateStyle: "medium" }) ?? "";
const amount = ({ hours, watched, count }) => amountCell(formatDuration(hours), `${watched}/${count}`);

/** One row per user, most hours first, with a column for each category of released titles. */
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
    element("thead", {}, element("tr", {}, columnHeading("User"), columnHeading("Total", "amount"),
      ...names.map((name) => columnHeading(name, "amount")), columnHeading("Joined"), columnHeading("Last update"))),
    element("tbody", {}, ...rows.map((person) => element("tr", {},
      element("th", { scope: "row" }, person.name, element("span", { textContent: person.email })),
      amount(person.total),
      ...person.categories.map(amount),
      element("td", { textContent: formatDate(person.joined) }),
      element("td", { textContent: formatDate(person.updated) })))));
}
