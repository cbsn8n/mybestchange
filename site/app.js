import { locales } from "./i18n.js";
import { dateRange, overviewSeries, quoteSeries, RateChart, sparkline } from "./charts.js";
import { BranchMap } from "./map.js";
import { dayMs, externalLink, hasQuote, icon, isRate, node, parseDay, todayInMalaysia } from "./shared.js";

const $ = (id) => document.getElementById(id);
const languageKey = "omyguide-language";
let language = preferredLanguage();
let locale;
let rateFormatter;
let deltaFormatter;
let shortDate;
let fullDate;

let snapshot;
let snapshotFailed = false;
let rows = [];
let ranks = new Map();
let snapshotDate = NaN;
let fresh = false;
let days = new Map();
let historyState = "loading";
let selectedRow;
let activeQuote;
let overviewPeriod = 30;
let quotePeriod = 30;
let historyActive = false;

const dialog = $("quote-dialog");
const estimateTip = node("div", "estimate-tip");
estimateTip.hidden = true;
estimateTip.setAttribute("aria-hidden", "true");
document.body.append(estimateTip);

function preferredLanguage() {
  try {
    const saved = localStorage.getItem(languageKey);
    if (Object.hasOwn(locales, saved)) return saved;
  } catch {
    // Browser storage can be unavailable in private or embedded views.
  }
  return /^ru(?:-|$)/i.test(navigator.language) ? "ru" : "en";
}

function t(key, values = {}) {
  return locales[language][key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

function format(value) {
  return isRate(value) ? rateFormatter.format(value) : t("noValue");
}

function delta(value) {
  // Snap to the displayed precision before applying a sign.
  return deltaFormatter.format(Math.round(value * 10_000) / 10_000 || 0);
}

function dateLabel(time, full = false) {
  return Number.isFinite(time) ? (full ? fullDate : shortDate).format(time) : t("noValue");
}

const branchMap = new BranchMap({
  t, format, dateLabel, isFresh: () => fresh, getSnapshotDate: () => snapshotDate,
});
const historyChart = new RateChart($("history-chart"), $("history-legend"), $("history-message"));
const quoteChart = new RateChart($("quote-chart"), $("quote-legend"), $("quote-message"));

function setLanguage(next, save = false) {
  language = next;
  locale = next === "ru" ? "ru-RU" : "en-MY";
  const numberOptions = { minimumFractionDigits: 4, maximumFractionDigits: 4 };
  rateFormatter = new Intl.NumberFormat(locale, numberOptions);
  deltaFormatter = new Intl.NumberFormat(locale, { ...numberOptions, signDisplay: "exceptZero" });
  shortDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  fullDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  if (save) {
    try { localStorage.setItem(languageKey, next); } catch { /* Keep the current language for this page. */ }
  }

  document.documentElement.lang = next;
  document.title = t("title");
  document.querySelector('meta[name="description"]').content = t("description");
  document.querySelector('meta[property="og:title"]').content = t("title");
  document.querySelector('meta[property="og:description"]').content = t("description");
  document.querySelector('meta[property="og:locale"]').content = t("ogLocale");
  document.querySelector('meta[property="og:locale:alternate"]').content = locales[next === "en" ? "ru" : "en"].ogLocale;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-aria]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.aria)));
  document.querySelectorAll("[data-title]").forEach((el) => { el.title = t(el.dataset.title); });
  document.querySelectorAll("[data-language]").forEach((el) => {
    el.setAttribute("aria-pressed", String(el.dataset.language === next));
  });
  document.querySelectorAll("[data-period]").forEach((button) => {
    button.textContent = t(button.dataset.period ? `period${button.dataset.period}` : "periodAll");
  });

  estimateTip.hidden = true;
  renderSnapshot();
  renderRows();
  branchMap.updateText();
  renderOverview();
  if (activeQuote) renderQuote();
}

function message(element, value) {
  element.textContent = value;
  element.hidden = !value;
}

function rateValue(row, side) {
  const value = node("span", "", format(row[side]));
  if (!row[`${side}_estimated`] || !isRate(row[side])) return value;
  const explanation = t(`${side}Estimated`);
  const mark = node("button", "estimate", "≈");
  mark.type = "button";
  mark.setAttribute("aria-label", explanation);
  function showTip() {
    estimateTip.textContent = explanation;
    estimateTip.hidden = false;
    const bounds = mark.getBoundingClientRect();
    const left = Math.max(8, Math.min(bounds.left, window.innerWidth - estimateTip.offsetWidth - 8));
    const top = bounds.top > estimateTip.offsetHeight + 8
      ? bounds.top - estimateTip.offsetHeight - 5 : bounds.bottom + 5;
    estimateTip.style.transform = `translate(${left}px, ${top}px)`;
  }
  mark.addEventListener("pointerenter", showTip);
  mark.addEventListener("focus", showTip);
  mark.addEventListener("click", showTip);
  mark.addEventListener("pointerleave", () => { estimateTip.hidden = true; });
  mark.addEventListener("blur", () => { estimateTip.hidden = true; });
  value.prepend(mark);
  return value;
}

function leaderCard(row) {
  const card = node("li", "leader");
  const name = node("h3");
  name.append(node("span", "rank-pill", ranks.get(row.id)), node("span", "", row.name));
  const rate = node("p", "leader-rate");
  rate.append(rateValue(row, "buy"), node("small", "", t("myr")));

  const best = rows[0].buy;
  const market = snapshot.market?.mid;
  const comparisons = [
    row.buy === best ? t("tiesBest") : t("gapBest", { value: delta(row.buy - best) }),
  ];
  if (isRate(market)) comparisons.push(t("gapMarket", { value: delta(row.buy - market) }));
  card.append(name, rate, node("p", "leader-note", comparisons.join(" · ")));

  if (row.maps_url) {
    const route = externalLink("", row.maps_url, "route");
    route.setAttribute("aria-label", t("routeTo", { name: row.name }));
    route.append(icon("i-route"), node("span", "", t("route")));
    card.append(route);
  }
  return card;
}

function renderSnapshot() {
  const market = snapshot?.market;
  const marketEl = $("market-rate");
  marketEl.textContent = format(market?.mid);
  if (market?.source && isRate(market.mid)) {
    marketEl.title = [market.source, market.date].filter(Boolean).join(" · ");
  } else {
    marketEl.removeAttribute("title");
  }
  $("snapshot-date").textContent = dateLabel(snapshotDate, true);
  $("best-title").textContent = t(snapshot && !fresh ? "bestAvailable" : "best");
  message($("freshness"), snapshot && !fresh ? t("stale", { date: dateLabel(snapshotDate, true) }) : "");
  const best = rows.filter(hasQuote).slice(0, 3);
  $("leaders").replaceChildren(...best.map(leaderCard));
  message($("leader-message"), best.length ? "" : t(snapshotFailed ? "latestError" : snapshot ? "noQuotes" : "loading"));
  message($("ranking-message"), snapshotFailed ? t("latestError") : "");
}

function selectBranches(row) {
  selectedRow = row;
  $("rate-rows").querySelectorAll("tr").forEach((tr) => {
    const pressed = tr.dataset.exchanger === row?.id;
    tr.classList.toggle("selected", pressed);
    tr.querySelector(".exchanger-button").setAttribute("aria-pressed", String(pressed));
  });
  branchMap.show(row);
  if (row) {
    const section = $("branches");
    const bounds = section.getBoundingClientRect();
    if (bounds.top < 0 || bounds.top > window.innerHeight * 0.8) {
      $("branches-title").focus({ preventScroll: true });
      section.scrollIntoView({ block: "start" });
    }
  } else {
    $("branches-title").focus({ preventScroll: true });
  }
}

function tableRow(row) {
  const tr = document.createElement("tr");
  tr.dataset.exchanger = row.id;
  const ranked = hasQuote(row);
  const selected = selectedRow?.id === row.id;
  tr.classList.toggle("selected", selected);

  const header = node("th");
  header.scope = "row";
  const select = node("button", "exchanger-button");
  select.type = "button";
  select.setAttribute("aria-label", t("showBranches", { name: row.name }));
  select.setAttribute("aria-pressed", String(selected));
  select.setAttribute("aria-controls", "branch-map");
  select.append(node("span", "rank-pill", ranked ? ranks.get(row.id) : t("noValue")), node("span", "", row.name));
  header.append(select);
  if (!ranked) header.append(node("span", "status", t(Object.hasOwn(locales[language], `status_${row.status}`)
    ? `status_${row.status}` : "noRate")));
  tr.append(header);

  for (const side of ["buy", "sell"]) {
    const td = node("td", ranked ? `numeric ${side}` : "numeric unavailable");
    td.append(ranked ? rateValue(row, side) : t("noValue"));
    tr.append(td);
  }

  const previous = days.get(snapshotDate - dayMs)?.quotes?.[row.id]?.buy;
  const change = ranked && isRate(previous) ? row.buy - previous : null;
  const roundedChange = change == null ? null : Math.round(change * 10_000);
  const tone = roundedChange > 0 ? "positive" : roundedChange < 0 ? "negative" : "unavailable";
  tr.append(node("td", `numeric ${tone}`, change == null ? t("noValue") : delta(change)));
  const trend = node("td", "spark-cell");
  trend.append(sparkline(days, snapshotDate, row.id, t("sparkLabel"), t("noValue")));
  tr.append(trend);

  const detail = node("td");
  const button = node("button", "chart-button");
  button.type = "button";
  const tooltip = t("viewChart", { name: row.name });
  button.title = tooltip;
  button.setAttribute("aria-label", tooltip);
  button.setAttribute("aria-haspopup", "dialog");
  button.append(icon("i-chart"));
  button.addEventListener("click", () => openQuote(row));
  detail.append(button);
  tr.append(detail);

  select.addEventListener("click", () => selectBranches(row));
  tr.addEventListener("click", (event) => {
    if (!event.target.closest("button, a")) selectBranches(row);
  });
  return tr;
}

function renderRows() {
  $("rate-rows").replaceChildren(...rows.map(tableRow));
}

function chartSettings() {
  return { t, format, locale, dateLabel };
}

function renderChart(chart, period, series) {
  if (historyState !== "ready") {
    chart.clear(t(historyState === "error" ? "historyError" : "historyLoading"));
    return;
  }
  const range = dateRange(days, snapshotDate, period);
  chart.render(range, series(range), chartSettings());
}

function renderOverview() {
  if (historyActive) renderChart(historyChart, overviewPeriod, (range) => overviewSeries(range, rows, t));
  else message($("history-message"), t(historyState === "error" ? "historyError" : "historyLoading"));
}

function renderQuote() {
  renderChart(quoteChart, quotePeriod, () => quoteSeries(activeQuote.id, t));
}

function openQuote(row) {
  activeQuote = row;
  quotePeriod = overviewPeriod;
  quoteChart.hiddenSeries.clear();
  $("dialog-title").textContent = row.name;
  updatePeriods(dialog.querySelector("[data-periods]"), quotePeriod);
  dialog.showModal();
  renderQuote();
}

function updatePeriods(group, current) {
  group.querySelectorAll("[data-period]").forEach((button) => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.period) === current));
  });
}

function setupPeriods() {
  for (const group of document.querySelectorAll("[data-periods]")) {
    const isDialog = dialog.contains(group);
    for (const period of [7, 30, 90, 0]) {
      const button = node("button");
      button.type = "button";
      button.dataset.period = period || "";
      button.addEventListener("click", () => {
        updatePeriods(group, period);
        if (isDialog) {
          quotePeriod = period;
          renderQuote();
        } else {
          overviewPeriod = period;
          renderOverview();
        }
      });
      group.append(button);
    }
    updatePeriods(group, 30);
  }
}

function whenVisible(element, callback) {
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    observer.disconnect();
    callback();
  }, { rootMargin: "180px" });
  observer.observe(element);
}

async function readJSON(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

async function loadSnapshot() {
  try {
    const data = await readJSON("data/latest.json");
    snapshotDate = parseDay(data?.date);
    if (!Array.isArray(data?.exchangers) || !Number.isFinite(snapshotDate)) throw new Error("Invalid snapshot");
    snapshot = data;
    fresh = snapshot.date === todayInMalaysia();
    rows = [...snapshot.exchangers].sort((a, b) =>
      Number(hasQuote(b)) - Number(hasQuote(a)) || (hasQuote(a) && hasQuote(b) ? b.buy - a.buy : 0));
    ranks = new Map(rows.filter(hasQuote).map((row, i) => [row.id, i + 1]));
    branchMap.setData(rows, ranks, fresh);
  } catch (error) {
    snapshotFailed = true;
    console.warn("Latest rates:", error);
  }
  renderSnapshot();
  renderRows();
  renderOverview();
}

async function loadHistory() {
  try {
    const data = await readJSON("data/history.json");
    if (!Array.isArray(data?.days)) throw new Error("Invalid history");
    days = new Map(data.days
      .map((day) => [parseDay(day?.date), day])
      .filter(([date]) => Number.isFinite(date))
      .sort(([a], [b]) => a - b));
    historyState = "ready";
  } catch (error) {
    historyState = "error";
    console.warn("Rate history:", error);
  }
  renderRows();
  renderOverview();
  if (activeQuote) renderQuote();
}

dialog.addEventListener("close", () => {
  activeQuote = undefined;
  quoteChart.clear();
});
document.querySelectorAll("[data-language]").forEach((button) => {
  button.addEventListener("click", () => setLanguage(button.dataset.language, true));
});
$("reset-map").addEventListener("click", () => selectBranches());
window.addEventListener("scroll", () => { estimateTip.hidden = true; }, { capture: true, passive: true });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") estimateTip.hidden = true;
});

setupPeriods();
setLanguage(language);
whenVisible($("branch-map"), () => branchMap.start());
whenVisible($("history-chart").parentElement, () => {
  historyActive = true;
  renderOverview();
});
loadSnapshot();
loadHistory();
