const table = document.querySelector(".sortable-table");
const body = table.tBodies[0];
const rows = Array.from(body.rows);
const search = document.getElementById("search");
const selectAll = table.querySelector("#select-all");
let sortedHeader;
let ascending = true;

function updateSelection() {
  if (!selectAll) return;
  const boxes = body.querySelectorAll('input[type="checkbox"]');
  const selected = Array.from(boxes).filter(box => box.checked).length;
  selectAll.disabled = boxes.length === 0;
  selectAll.checked = selected > 0 && selected === boxes.length;
  selectAll.indeterminate = selected > 0 && selected < boxes.length;
}

if (selectAll) {
  selectAll.addEventListener("change", () => {
    for (const box of body.querySelectorAll('input[type="checkbox"]')) {
      box.checked = selectAll.checked;
    }
    updateSelection();
  });
  body.addEventListener("change", updateSelection);
}

function renderRows() {
  const term = search.value.trim().toLowerCase();
  const visible = term ? rows.filter(row =>
    Array.from(row.querySelectorAll("td[data-searchable]")).some(cell =>
      cell.textContent.toLowerCase().includes(term)
    )
  ) : rows;
  // Detached rows retain their selection but are excluded from TAN submissions.
  body.replaceChildren(...visible);
  updateSelection();
}

search.addEventListener("input", renderRows);
search.form.addEventListener("submit", event => {
  event.preventDefault();
  renderRows();
  const url = new URL(location.href);
  const term = search.value.trim();
  if (term) url.searchParams.set("search", term);
  else url.searchParams.delete("search");
  history.replaceState(history.state, "", url);
});

function cellValue(row, header) {
  const cell = row.cells[header.cellIndex];
  return cell.querySelector("time[data-local-date]")?.dateTime ?? cell.textContent.trim();
}

function compareValues(a, b, type) {
  const direction = ascending ? 1 : -1;
  if (type === "number") {
    const left = Number(a || NaN);
    const right = Number(b || NaN);
    if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1;
    if (Number.isFinite(left)) return direction * (left - right);
  }
  if (type === "date") {
    const difference = Date.parse(a) - Date.parse(b);
    if (Number.isFinite(difference)) return direction * difference;
  }
  return direction * a.localeCompare(b);
}

for (const header of table.querySelectorAll("th.sortable")) {
  header.style.cursor = "pointer";
  header.addEventListener("click", () => {
    ascending = header !== sortedHeader || !ascending;
    if (sortedHeader) {
      sortedHeader.querySelector(".sort-indicator").textContent = "";
      sortedHeader.removeAttribute("aria-sort");
    }
    sortedHeader = header;
    header.querySelector(".sort-indicator").textContent = ascending ? " ▲" : " ▼";
    header.setAttribute("aria-sort", ascending ? "ascending" : "descending");
    rows.sort((a, b) => compareValues(cellValue(a, header), cellValue(b, header), header.dataset.sort));
    renderRows();
  });
}

renderRows();
