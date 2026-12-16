import { copy } from "./copy.js";
import { hasQuote, isRate, parseDay, todayInMalaysia } from "../shared.js";
import { dateRange, overviewSeries, quoteSeries, RateChart } from "../charts.js";
import { BranchMap } from "../map.js";

const themes = ["gallery", "overview", "terminal", "wallet", "settlement", "explorer"];
const requested = Number(new URLSearchParams(location.search).get("v"));
const version = themes[requested] ? requested : 0;
const theme = themes[version];
document.body.className = theme;
const root = document.querySelector("#root");
const storageKey = "omyguide-language";
let language = navigator.language.startsWith("ru") ? "ru" : "en";
try {
  const saved = localStorage.getItem(storageKey);
  if (Object.hasOwn(copy, saved)) language = saved;
} catch { /* Use browser preferences when storage is unavailable. */ }
const chosen = new URLSearchParams(location.search).get("lang");
if (Object.hasOwn(copy, chosen)) language = chosen;
const labels = copy[language];
const t = (key, vars = {}) => labels[key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);
const locale = language === "ru" ? "ru-RU" : "en-MY";
document.documentElement.lang = language;
document.title = `${version ? labels.names[version - 1] : labels.gallery} · OMYGUIDE`;
const family = {
  gallery: "Manrope:wght@400;500;600;700;800",
  overview: "Inter:wght@400;500;600;700;800",
  terminal: "IBM+Plex+Mono:wght@400;500;600",
  wallet: "Manrope:wght@400;500;600;700;800",
  settlement: "Golos+Text:wght@400;500;600;700;800",
  explorer: "Onest:wght@400;500;600;700;800",
};
const font = document.createElement("link");
font.rel = "stylesheet";
font.href = `https://fonts.googleapis.com/css2?family=${family[theme]}&display=swap`;
document.head.append(font);

const esc = value => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const rate = new Intl.NumberFormat(locale, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const money = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const format = number => isRate(number) ? rate.format(number) : "—";
const dateLabel = (date, year = false) => new Date(date).toLocaleDateString(locale, {
  timeZone: "UTC", day: "numeric", month: "short", year: year ? "numeric" : undefined,
});
const languageSwitch = `<button id="language" aria-label="${labels.language}">${language === "ru" ? "EN" : "RU"}</button>`;
const telegram = `<a class="telegram" href="https://t.me/omgexchange" aria-label="Telegram" target="_blank" rel="noopener">${icon("plane")}<span>Telegram</span></a>`;
const galleryLink = `<a href="./?lang=${language}" class="grid-link" title="${labels.gallery}" aria-label="${labels.gallery}">${icon("grid")}</a>`;

function gallery() {
  return `<header class="frame"><b>OMYGUIDE</b><a href="../">${labels.original} ${icon("go")}</a>${languageSwitch}</header>
    <main class="frame"><h1>${labels.gallery}</h1><div class="previews">
    ${labels.names.map((name, index) => `<a href="?v=${index + 1}&amp;lang=${language}">
      <img src="preview-${index + 1}.jpg" alt="" width="1200" height="800">
      <div><h2>${name}</h2><p>${labels.notes[index]}</p>${icon("go")}</div></a>`).join("")}
    </div></main>`;
}

let snapshot;
let rows;
let quotes;
let best;
let fresh;
let date;
let amount = 1000;
const number = n => String(n).padStart(2, "0");
const name = row => esc(row.name);
const buy = row => hasQuote(row) ? (row.buy_estimated
  ? `<abbr title="${labels.buyEstimated}">≈</abbr>` : "") + format(row.buy) : "—";
// Round each payout to sen before comparing it with the leader.
function payoutSen(row) {
  return Math.round(Math.round(amount * 100) * Math.round(row.buy * 10000) / 10000);
}
function difference(row) {
  return money.format((payoutSen(row) - payoutSen(best)) / 100);
}
const initials = row => esc(row.name.match(/[A-Z]/g)?.slice(0, 2).join("") || row.name[0]);
const route = row => `<a href="${esc(row.maps_url)}" class="route" target="_blank" rel="noopener" aria-label="${t("routeTo", {name:name(row)})}">${labels.route} ${icon("go")}</a>`;
const chartButton = row => `<button class="chart-btn" data-history="${esc(row.id)}" aria-label="${t("viewChart", {name:name(row)})}">${icon("trend")}</button>`;
const show = (row, text = labels.show) => `<button class="show" data-map="${esc(row.id)}">${icon("pin")}${text}</button>`;
const payout = row => `<output data-payout="${esc(row.id)}">${money.format(payoutSen(row) / 100)}</output>`;
const stamp = () => `<span class="stamp ${fresh ? "" : "old"}">${fresh ? labels.updated : labels.archive} ${date}</span>`;
const market = () => isRate(snapshot.market?.mid)
  ? `<span class="market">${labels.marketLabel} <b>${format(snapshot.market.mid)}</b></span>` : "";

function header(mark, title) {
  return `<header class="frame">
    <a class="logo" href="?v=${version}&amp;lang=${language}">${mark ? icon(mark) : ""}${title}</a>
    <nav><a href="#rates">${labels.navRates}</a><a href="#map">${labels.navMap}</a>
    <button data-history="">${labels.navHistory}</button></nav>
    ${telegram}${languageSwitch}${galleryLink}
  </header>`;
}

function converter() {
  return `<div class="converter">
    <label><span>${labels.amount}</span><div><input id="amount" type="text" inputmode="decimal" maxlength="12" value="${amount}" aria-label="${labels.amount}, USD"><b>USD</b></div></label>
    ${theme === "overview" ? quickAmounts() : icon("right")}
    <div class="result"><span>${labels.receive}</span><div>${payout(best)}<b>MYR</b></div></div>
  </div>`;
}

function table(data = rows) {
  return `<div class="table-box"><table>
    <thead><tr><th>${labels.exchanger}</th><th>BUY</th><th>SELL</th>
    <th>${theme === "terminal" ? labels.spread : labels.receive + " · MYR"}</th><th></th></tr></thead>
    <tbody>${data.map(row => {
      const active = hasQuote(row);
      const sell = active ? format(row.sell) : "—";
      const metric = theme === "terminal"
        ? (active && isRate(row.sell) ? rate.format(row.sell - row.buy) : "—")
        : (active ? payout(row) : "—");
      return `<tr><th scope="row"><button data-map="${esc(row.id)}">
          <small>${active ? number(quotes.indexOf(row) + 1) : "—"}</small>${name(row)}</button></th>
        <td>${buy(row)}</td><td>${sell}</td><td>${metric}</td>
        <td>${chartButton(row)} ${show(row, "")}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

function mapBlock() {
  return `<section id="map">
    <div class="map-head"><h2>${labels.branches}</h2>
    <div id="map-selection" hidden><b id="selected-branches"></b><button id="reset-map">${labels.allBranches}</button></div>
    <div id="map-legend">${labels.branchesCount} · ${rows.reduce((n,row) => n + row.branches.length, 0)}</div></div>
    <div class="map-view"><div id="branch-map" role="region" aria-label="${labels.branches}"></div>
    <div id="map-controls" hidden><button id="zoom-in" aria-label="${labels.zoomIn}">+</button><button id="zoom-out" aria-label="${labels.zoomOut}">−</button></div>
    <p id="map-message" hidden></p></div>
  </section>`;
}

function quickAmounts() {
  return `<div class="presets">${[100, 500, 1000, 5000].map(value =>
    `<button data-amount="${value}" aria-pressed="${value === amount}">$${value}</button>`
  ).join("")}</div>`;
}

function overview() {
  const average = quotes.reduce((sum, row) => sum + row.buy, 0) / quotes.length;
  return `<div class="masthead">${header("columns", "OMYGUIDE")}</div>
    <main class="frame">
      <div class="overview-title"><h1>${labels.cashRates}</h1>
        <span class="place">${icon("pin")} ${labels.city}</span>${stamp()}</div>
      <section class="metrics" aria-label="${labels.comparison}">
        <div><span>USD / MYR</span><strong>${labels.perDollar}</strong></div>
        <div><span>${labels.leader}</span><strong>${buy(best)}</strong></div>
        <div><span>${labels.average}</span><strong>${format(average)}</strong></div>
        <div><span>${labels.market}</span><strong>${format(snapshot.market?.mid)}</strong></div>
      </section>
      <div class="overview-grid">
        <section id="rates">
          <div class="panel-head"><h2>${labels.rankingTitle}</h2>
            <button data-history="">${icon("trend")} ${labels.history}</button></div>
          ${table()}
        </section>
        <aside>
          <h2>${labels.calculator}</h2>
          ${converter()}
          <div class="bank-winner"><span>${labels.calcHint}</span>
            <b>${name(best)}</b><span>1 USD = ${buy(best)} MYR</span>
          </div>
          ${route(best)}
          ${show(best, labels.branches)}
        </aside>
      </div>
      ${mapBlock()}
    </main>`;
}

function terminal() {
  const last = quotes.at(-1);
  const range = best.buy - last.buy;
  return `${header("swap", "OMYGUIDE")}
    <main class="frame">
      <div class="pair"><h1>USD<span>/</span>MYR</h1>
      <span>${icon("pin")} ${labels.city}</span>${stamp()}</div>
      <div class="dashboard"><section class="bars">
        <div class="panel-head"><h2>${labels.comparison}</h2><span>BUY · MYR</span></div>
        <div class="bar-grid">${quotes.map(row => {
          const ratio = range ? (row.buy - last.buy) / range : 1;
          return `<button data-map="${esc(row.id)}"><span>${name(row)}</span>
            <i style="--length:${12 + 88 * ratio}%"></i><b>${buy(row)}</b></button>`;
        }).join("")}</div>
        <div class="scale"><span>${labels.range}</span>${format(last.buy)} — ${format(best.buy)}</div>
      </section>
      <aside><section class="ticker"><div class="panel-head"><h2>${labels.leader}</h2>${market()}</div>
        <strong>${buy(best)}</strong><div class="winner">${name(best)} ${route(best)}</div></section>
        ${converter()}</aside></div>
      <section id="rates"><div class="heading"><h2>${labels.latest}</h2><button data-history="">${icon("trend")} ${labels.history}</button></div>${table()}</section>
      ${mapBlock()}
    </main>`;
}

function wallet() {
  return `${header("swap", "omyguide")}
    <main class="frame">
      <section class="purse"><div class="wallet-copy">
        <div class="place">${icon("pin")} ${labels.city}</div>
        <h1>${labels.get}<br><span>${labels.getEnd}</span></h1>
        ${converter()}
        <div class="hint">${labels.calcHint} · ${name(best)} &nbsp; <b>${buy(best)}</b></div>
      </div><img src="coins.webp" alt=""></section>
      <section id="rates"><div class="heading"><h2>${labels.offers}</h2>${stamp()}${market()}</div>
        <div class="bids">${quotes.map(row => `<article>
          <div class="avatar">${initials(row)}</div>
          <div><h3>${name(row)}</h3><button class="bid-map" data-map="${esc(row.id)}">${icon("pin")}${labels.branchesCount} · ${row.branches.length}</button></div>
          <div class="quote">BUY <b>${buy(row)}</b></div><div class="quote">SELL <b>${format(row.sell)}</b></div>
          <div class="sum">${payout(row)} MYR</div>${chartButton(row)}${route(row)}
        </article>`).join("")}</div>
      </section>${mapBlock()}
    </main>`;
}

function settlement() {
  return `${header("swap", "OMYGUIDE")}
    <main>
      <section class="settlement-band"><div class="frame">
        <div class="settlement-title"><h1>${labels.exchange}</h1>
          <span class="place">${icon("pin")} ${labels.city}</span>${stamp()}</div>
        ${converter()}
        <div class="settlement-tools">${quickAmounts()}
          <div>${labels.bestRate} <b>${buy(best)}</b> · ${name(best)}</div>
        </div>
      </div></section>
      <div class="frame">
        <section id="rates">
          <div class="heading"><h2>${labels.rankingBySum}</h2>${market()}
            <button data-history="">${icon("trend")} ${labels.history}</button>
          </div>
          <div class="payment-list">
            <div class="payment-head"><span>${labels.exchanger}</span><span>BUY</span>
              <span>${labels.destination}</span><span>${labels.difference}</span></div>
            ${quotes.map(row => `<article class="payment">
              <button data-map="${esc(row.id)}">${name(row)}
                <small>${icon("pin")} ${labels.branchesCount} · ${row.branches.length}</small>
              </button>
              <span class="unit-price">${buy(row)}</span>
              <strong>${payout(row)}</strong>
              <span class="difference">${best.buy === row.buy
                ? labels.bestRate
                : `<output data-gap="${esc(row.id)}">${difference(row)}</output>`}</span>
              <div class="payment-actions">${chartButton(row)}${route(row)}</div>
            </article>`).join("")}
          </div>
        </section>
        ${mapBlock()}
      </div>
    </main>`;
}

function explorer() {
  return `${header("compass", "OMYGUIDE")}
    <main class="frame" id="rates">
      <div class="atlas">
        <aside>
          <div class="map-intro"><div class="place">${icon("pin")} ${labels.city}</div>
          <h1>USD ${icon("right")} MYR</h1>
          <div class="meta">${stamp()}${market()}</div>
          <label class="search">${icon("search")}<input type="search" placeholder="${labels.find}" aria-label="${labels.find}"></label>
          <div class="filters">${[labels.all,labels.top,labels.withRate].map((text,i) => `<button data-filter="${i}" aria-pressed="${i===0}">${text}</button>`).join("")}</div>
          </div><div class="places"></div>
        </aside>${mapBlock()}
      </div>
      <section><div class="heading"><h2>${labels.comparison}</h2></div>${converter()}${table()}</section>
    </main>`;
}

async function read(file) {
  const response = await fetch(`../data/${file}.json`, { cache: "no-cache" });
  if (!response.ok) throw new Error(response.status);
  return response.json();
}

function setupCharts() {
  const dialog = document.querySelector("dialog");
  const chart = new RateChart(dialog.querySelector("canvas"), dialog.querySelector(".legend"), dialog.querySelector("p"));
  const periods = dialog.querySelector(".periods");
  dialog.querySelector(".close").ariaLabel = labels.close;
  let days;
  let row;
  let period = 30;
  function draw() {
    const range = dateRange(days, parseDay(snapshot.date), period);
    const series = row ? quoteSeries(row.id, t) : overviewSeries(range, rows, t);
    chart.render(range, series, { t, format, dateLabel, locale });
    periods.querySelectorAll("button").forEach(b => b.ariaPressed = String(+b.value === period));
  }
  periods.innerHTML = [7, 30, 90, 0].map(n =>
    `<button value="${n}">${labels["period" + (n || "All")]}</button>`).join("");
  periods.onclick = event => {
    if (!event.target.matches("button")) return;
    period = Number(event.target.value);
    if (days) draw();
  };
  dialog.onclose = () => chart.clear();
  root.addEventListener("click", async event => {
    const button = event.target.closest("[data-history]");
    if (!button) return;
    row = rows.find(item => item.id === button.dataset.history);
    dialog.querySelector("h2").textContent = row ? row.name : labels.history;
    chart.canvas.ariaLabel = row ? labels.quoteChartLabel : labels.historyChartLabel;
    chart.hiddenSeries.clear();
    dialog.showModal();
    chart.clear(labels.historyLoading);
    try {
      if (!days) {
        const data = await read("history");
        days = new Map(data.days.map(day => [parseDay(day.date), day])
          .filter(([time]) => Number.isFinite(time)).sort((a,b) => a[0]-b[0]));
      }
      if (dialog.open) draw();
    } catch {
      chart.clear(labels.historyError);
    }
  });
}

function setupMap() {
  const map = new BranchMap({
    t, format, dateLabel, isFresh: () => fresh, getSnapshotDate: () => parseDay(snapshot.date),
  });
  const ranks = new Map(quotes.map((row,i) => [row.id, i+1]));
  const mapSection = document.querySelector("#map");
  function filterMap(data) {
    map.setData(data, ranks, fresh);
    document.querySelector("#map-legend").textContent = labels.branchesCount + " · " +
      data.reduce((sum,row) => sum + row.branches.length, 0);
  }
  filterMap(rows);
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      map.start();
      observer.disconnect();
    }
  }, { rootMargin: "150px" });
  observer.observe(mapSection);
  function select(row) {
    map.show(row);
    document.querySelectorAll(".places button").forEach(item => {
      item.ariaPressed = String(item.dataset.map === row?.id);
    });
  }
  let results = rows;
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-map]");
    if (!button) return;
    const id = button.dataset.map;
    if (button.closest("table") && theme === "explorer") {
      document.querySelector(".search input").value = "";
      document.querySelector('[data-filter="0"]').click();
    }
    select(results.find(item => item.id === id));
    if (theme !== "explorer" || innerWidth <= 760 || !button.closest(".places")) {
      mapSection.scrollIntoView({ block: "center" });
    }
  });
  document.querySelector("#reset-map").onclick = () => select();
  if (theme !== "explorer") return;
  const search = document.querySelector(".search input");
  const filters = document.querySelector(".filters");
  let filter = 0;
  function renderResults() {
    const term = search.value.trim().toLowerCase();
    const pool = [rows, quotes.slice(0, 3), quotes][filter];
    results = pool.map(row => ({
      ...row,
      branches: row.branches.filter(branch =>
        `${row.name} ${branch.name} ${branch.address}`.toLowerCase().includes(term)),
    })).filter(row => row.branches.length);
    document.querySelector(".places").innerHTML = results.map(row => `<button data-map="${esc(row.id)}">
      <i>${ranks.get(row.id) || icon("pin")}</i>
      <span><b>${name(row)}</b><small>${esc(row.branches[0].name)} ${row.branches.length > 1 ? "+" + (row.branches.length - 1) : ""}</small></span>
      <strong>${buy(row)}</strong>${icon("right")}</button>`).join("") || `<p>${labels.empty}</p>`;
    select();
    filterMap(results);
  }
  filters.onclick = event => {
    const selected = event.target.closest("button");
    if (!selected) return;
    filter = Number(selected.dataset.filter);
    filters.querySelectorAll("button").forEach(b => b.ariaPressed = String(b === selected));
    renderResults();
  };
  search.oninput = renderResults;
  renderResults();
}

function setupCalculator() {
  const input = document.querySelector("#amount");
  const presets = document.querySelectorAll("[data-amount]");
  presets.forEach(button => {
    button.onclick = () => {
      input.value = button.dataset.amount;
      input.dispatchEvent(new Event("input"));
    };
  });
  input.oninput = () => {
    const value = input.value.trim().replace(",", ".");
    const valid = /^\d+(\.\d{0,2})?$/.test(value);
    amount = valid ? Number(value) : 0;
    input.ariaInvalid = String(!valid && !!value);
    presets.forEach(button => {
      button.ariaPressed = String(valid && amount === Number(button.dataset.amount));
    });
    document.querySelectorAll("[data-gap]").forEach(output => {
      const row = quotes.find(row => row.id === output.dataset.gap);
      output.value = valid ? difference(row) : "—";
    });
    document.querySelectorAll("[data-payout]").forEach(output => {
      const row = quotes.find(row => row.id === output.dataset.payout);
      output.value = valid ? money.format(payoutSen(row) / 100) : "—";
    });
  };
}

async function start() {
  if (!version) {
    root.innerHTML = gallery();
    return;
  }
  root.textContent = labels.loading;
  try {
    snapshot = await read("latest");
    rows = snapshot.exchangers.toSorted((a,b) =>
      (hasQuote(b) ? b.buy : 0) - (hasQuote(a) ? a.buy : 0));
    quotes = rows.filter(hasQuote);
    best = quotes[0];
    fresh = snapshot.date === todayInMalaysia();
    date = dateLabel(parseDay(snapshot.date), true);
  } catch {
    root.innerHTML = `<main>${labels.latestError} ${galleryLink}</main>`;
    return;
  }
  if (!best) {
    root.innerHTML = `<main>${labels.noQuotes} ${galleryLink}</main>`;
    return;
  }
  const pages = { overview, terminal, wallet, settlement, explorer };
  root.innerHTML = pages[theme]() + `<footer class="frame">
    <div><b>BUY</b> ${labels.buyDescription} <b>SELL</b> ${labels.sellDescription}</div>
    <p>${labels.disclaimer}</p>
    <div class="links"><a href="./?lang=${language}">${icon("grid")} ${labels.gallery}</a>
    <button data-history="">${icon("trend")} ${labels.history}</button>${telegram}</div>
  </footer>`;
  root.querySelectorAll("button.show").forEach(button => {
    button.ariaLabel = t("showBranches", { name: rows.find(row => row.id === button.dataset.map).name });
  });
  setupCalculator();
  setupMap();
  setupCharts();
}

root.addEventListener("click", event => {
  if (!event.target.closest("#language")) return;
  const next = language === "ru" ? "en" : "ru";
  try { localStorage.setItem(storageKey, next); } catch { /* Use URL selection. */ }
  const url = new URL(location.href);
  url.searchParams.set("lang", next);
  location.assign(url);
});
start();
