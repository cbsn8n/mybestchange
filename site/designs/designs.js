import { copy } from "./copy.js?v=6";
import { setupSort, setupCalendar, setupBestChart } from "./wallet-ui.js?v=5";
import { dayMs, hasQuote, isRate, parseDay, todayInMalaysia } from "../shared.js";
import { dateRange, overviewSeries, quoteSeries, RateChart } from "../charts.js";
import { BranchMap } from "../map.js?v=2";
import { WalletMap } from "./wallet-map.js?v=6";

const themes = ["gallery", "overview", "terminal", "wallet", "settlement", "explorer"];
const home = document.body.hasAttribute("data-home");
const params = new URLSearchParams(location.search);
const requested = home ? themes.indexOf("wallet") : Number(params.get("v"));
const assetPath = new URL("./", import.meta.url).href;
const pageLanguage = document.body.dataset.home;
const siteRoot = new URL("../", import.meta.url);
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
const chosen = params.get("lang");
if (pageLanguage === "ru") language = "ru";
if (Object.hasOwn(copy, chosen)) language = chosen;
function localPage(lang) {
  const url = new URL(lang === "ru" ? "ru/" : "./", siteRoot);
  url.search = location.search;
  url.searchParams.delete("lang");
  url.hash = location.hash;
  return url;
}
const labels = copy[language];
const t = (key, vars = {}) => labels[key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);
const locale = language === "ru" ? "ru-RU" : "en-MY";
document.documentElement.lang = language;
if (!home) document.title = theme === "wallet" ? `mybestchange · USD / MYR · ${labels.location}`
  : `${version ? labels.names[version - 1] : labels.gallery} · OMYGUIDE`;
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
const nextLanguage = language === "ru" ? "en" : "ru";
const languageSwitch = pageLanguage
  ? `<a id="language" href="${esc(localPage(nextLanguage).href)}" hreflang="${nextLanguage}" aria-label="${labels.language}">${nextLanguage.toUpperCase()}</a>`
  : `<button id="language" aria-label="${labels.language}">${nextLanguage.toUpperCase()}</button>`;
const telegram = `<a class="telegram" href="https://t.me/omgexchange" aria-label="Telegram" target="_blank" rel="noopener">${icon("plane")}<span>Telegram</span></a>`;
const galleryLink = home ? "" : `<a href="./?lang=${language}" class="grid-link" title="${labels.gallery}" aria-label="${labels.gallery}">${icon("grid")}</a>`;

function gallery() {
  return `<header class="frame"><b>OMYGUIDE</b><a href="../">${labels.original} ${icon("go")}</a>${languageSwitch}</header>
    <main class="frame"><h1>${labels.gallery}</h1><div class="previews">
    ${labels.names.map((name, index) => `<a href="?v=${index + 1}&amp;lang=${language}">
      <img src="preview-${index + 1}.jpg?v=7" alt="" width="1200" height="800">
      <div><h2>${name}</h2><p>${labels.notes[index]}</p>${icon("go")}</div></a>`).join("")}
    </div></main>`;
}

let snapshot;
let rows;
let quotes;
let best;
let fresh;
let date;
let amount = theme === "wallet" ? 100 : 1000;
const number = n => String(n).padStart(2, "0");
const name = row => esc(row.name);
const buy = row => hasQuote(row) ? (row.buy_estimated
  ? `<abbr title="${labels.buyEstimated}">≈</abbr>` : "") + format(row.buy) : "—";
// Round each payout to sen before comparing it with the leader.
function payoutSen(row, value = amount) {
  return Math.round(Math.round(value * 100) * Math.round(row.buy * 10000) / 10000);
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
    <a class="logo" href="${theme === "wallet" ? "#root" : `?v=${version}&amp;lang=${language}`}">${mark ? icon(mark) : ""}${title}</a>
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

const sortOptions = {
  byBuy: (a, b) => b.buy - a.buy,
  bySell: (a, b) => (isRate(a.sell) ? a.sell : Infinity) - (isRate(b.sell) ? b.sell : Infinity),
  byName: (a, b) => a.name.localeCompare(b.name, locale),
  byBranches: (a, b) => b.branches.length - a.branches.length,
};

const mark = !home && ["1", "2", "3", "4"].includes(params.get("mark")) ? Number(params.get("mark")) : 1;
const abuseEmail = "";

function wordmark(id = mark) {
  return `<img src="${assetPath}marks/${id}.svg" alt="" width="36" height="36"><span>mybestchange</span>`;
}

function markChoices() {
  if (home || !params.has("marks")) return "";
  return `<section class="mark-choices frame"><h2>${labels.previewMark}</h2>
    ${labels.logoOptions.map((label, i) => `<a href="?v=3&amp;lang=${language}&amp;marks=1&amp;mark=${i + 1}"
      aria-current="${i + 1 === mark}"><img src="${assetPath}marks/${i + 1}.svg" alt="">${i + 1}. ${label}</a>`).join("")}
    <a href="?v=3&amp;lang=${language}&amp;mark=${mark}">${labels.close}</a></section>`;
}

function walletFooter() {
  const email = abuseEmail && `<a href="mailto:${esc(abuseEmail)}">${esc(abuseEmail)}</a>`;
  return `<aside class="notice frame" id="notice">
      <h2>${labels.legalHeading}</h2>
      <p>${labels.info}</p><p>${labels.liability}</p><p>${labels.rights}</p>
      ${email ? `<p>${labels.report} ${email}. ${labels.reportDetails}</p>` : ""}
      <details id="sources"><summary>${labels.sources}</summary>
        <p><b>BUY</b> ${labels.buyDescription} <b>SELL</b> ${labels.sellDescription}</p>
        <div>${rows.map(row => `<a target="_blank" rel="noopener" href="${esc(row.website)}">${name(row)}</a>`).join("")}</div>
      </details>
    </aside>
    <footer class="wallet-footer"><div class="frame">
      <div class="footer-row">
        <div><a href="#root" class="logo">${wordmark()}</a><p>${labels.footerText}</p></div>
        <nav aria-label="${labels.navigation}"><a href="#rates">${labels.navRates}</a>
          <a href="#map">${labels.navMap}</a><button data-history="">${labels.navHistory}</button></nav>
        ${telegram}
      </div>
      <div class="footer-end"><span>© ${new Date().getFullYear()} mybestchange</span>
        <a href="#notice">${labels.legalHeading}</a>
        ${email ? `<a href="mailto:${esc(abuseEmail)}">${labels.contact}</a>` : ""}
        <a href="#root">${labels.topLink} ${icon("right")}</a>
      </div>
    </div></footer>`;
}

function wallet() {
  document.querySelector('link[rel="icon"]').href = `${assetPath}marks/${mark}.svg`;
  return `${markChoices()}${header("", wordmark())}
    <main class="frame">
      <section class="purse">
        <div class="wallet-copy">
          <h1>${labels.bestOn} <button id="quote-day" aria-expanded="false" aria-controls="day-calendar" disabled></button><br>${labels.country}</h1>
          <div id="day-calendar" class="wallet-popup" role="group" aria-label="${labels.snapshot}" hidden></div>
          <div class="wallet-rate">
            <button id="best-offer" aria-live="polite"></button>
            <div class="rate-unit">${labels.forUSD}
              <button id="edit-usd" aria-label="${labels.changeUSD}">1 USD</button>
              <div class="usd-field" hidden>
                <input id="hero-usd" inputmode="decimal" maxlength="10" aria-label="${labels.changeUSD}">USD
                <div class="usd-steps">
                  <button value="1" aria-label="${labels.addUSD}">${icon("chevron")}</button>
                  <button value="-1" aria-label="${labels.subtractUSD}">${icon("chevron")}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <figure class="best-graph" aria-label="${labels.bestChart}">
          <div class="chart-window" role="group" aria-label="${labels.period}">
            <button value="7" aria-pressed="true">${labels.week}</button>
            <button value="30" aria-pressed="false">${labels.month}</button>
          </div>
          <div class="best-plot">${labels.historyLoading}</div>
        </figure>
      </section>
      <section id="rates"><div class="heading">
        <div class="offer-title"><h2>${labels.offers}</h2>
          <div class="sort-wrap">
            <button class="offer-sort" id="sort-offers" aria-haspopup="menu"
              aria-controls="sort-list" aria-expanded="false">${icon("sort")}</button>
            <div id="sort-list" class="wallet-popup" role="menu" aria-label="${labels.sortBy}" hidden></div>
          </div>
        </div>
        <div id="wallet-market"></div>
        <label class="wallet-amount">${labels.cashAmount}
          <span><input id="amount" type="text" inputmode="decimal" maxlength="12" value="${amount}" aria-label="${labels.cashAmount}, USD">USD</span>
        </label>
      </div>
        <div class="bids"></div>
      </section>${mapBlock()}
    </main>${walletFooter()}`;
}

function setupWallet(refreshMap) {
  const latest = snapshot;
  const anchor = parseDay(latest.date);
  const dates = new Map([[anchor, latest]]);
  const dailyBest = new Map();
  const renderGraph = setupBestChart(locale, labels, format);
  const renderDate = setupCalendar(dates, locale, labels, chooseDay);
  const list = document.querySelector(".bids");
  const link = document.querySelector("#best-offer");
  const edit = document.querySelector("#edit-usd");
  const usd = document.querySelector("#hero-usd");
  const field = document.querySelector(".usd-field");
  const steps = field.querySelectorAll(".usd-steps button");
  const listInput = document.querySelector("#amount");
  let order = "byBuy";
  let units = 1;

  function renderOffers() {
    const sorted = quotes.toSorted(sortOptions[order]);
    list.innerHTML = sorted.map(row => `<article tabindex="-1" data-leader="${row.buy === best.buy}">
      <div class="avatar"><span>${initials(row)}</span><img src="${assetPath}logos/${encodeURIComponent(row.id)}.png" alt=""></div>
      <div><h3>${name(row)}</h3><button class="bid-map" data-map="${esc(row.id)}">${icon("pin")}${labels.branchesCount} · ${row.branches.length}</button></div>
      <div class="quote">BUY <b>${buy(row)}</b></div><div class="quote">SELL <b>${format(row.sell)}</b></div>
      <div class="sum${row.buy === best.buy ? " result" : ""}">${payout(row)} MYR</div>${chartButton(row)}${route(row)}
    </article>`).join("");
    listInput.dispatchEvent(new Event("input"));
  }
  list.addEventListener("error", event => {
    if (event.target.matches(".avatar img")) event.target.remove();
  }, true);
  setupSort(labels, sortOptions, key => { order = key; renderOffers(); });
  link.onclick = () => {
    const winners = list.querySelectorAll('[data-leader="true"]');
    winners[0].focus({ preventScroll: true });
    winners[0].scrollIntoView({
      block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    winners.forEach(item => item.classList.add("highlighted"));
  };

  function renderValue(value) {
    const result = value === 1 ? format(best.buy) : money.format(payoutSen(best, value) / 100);
    link.textContent = (best.buy_estimated ? "≈" : "") + result;
    link.ariaLabel = `${link.textContent} · ${labels.goToOffer}`;
    link.dataset.length = result.length > 12 ? "large" : result.length > 8 ? "medium" : "short";
  }
  edit.onclick = () => {
    edit.hidden = true;
    field.hidden = false;
    showUnits(units);
    usd.focus();
    usd.select();
  };
  function validUnits() {
    const raw = usd.value.trim().replace(",", ".");
    return /^\d+(\.\d{0,2})?$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
  }
  function showUnits(value) {
    usd.value = value.toLocaleString(locale, { useGrouping: false });
    usd.dispatchEvent(new Event("input"));
  }
  function nextUnits(step) {
    const current = validUnits() ?? units;
    const next = (Math.round(current * 100) + step * 100) / 100;
    return next > 0 && String(next).length <= usd.maxLength ? next : null;
  }
  function stepUnits(step) {
    const next = nextUnits(step);
    if (next !== null) showUnits(next);
  }
  for (const button of steps) {
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => stepUnits(Number(button.value));
  }
  usd.oninput = () => {
    const value = validUnits();
    usd.ariaInvalid = String(!value);
    for (const button of steps) button.ariaDisabled = String(nextUnits(Number(button.value)) === null);
    if (value) renderValue(value);
    else link.textContent = "—";
  };
  function finishEdit(commit) {
    if (field.hidden) return;
    const value = validUnits();
    if (commit && value && value !== units) {
      units = value;
      listInput.value = usd.value.trim();
      listInput.dispatchEvent(new Event("input"));
    }
    field.hidden = true;
    usd.ariaInvalid = "false";
    edit.hidden = false;
    edit.textContent = units.toLocaleString(locale) + " USD";
    renderValue(units);
  }
  // Wait for the click before collapsing the editor, so it can't move a
  // tapped control between mousedown and mouseup on narrow screens.
  let clickingOutside = false;
  document.addEventListener("mousedown", event => {
    clickingOutside = !field.hidden && !field.contains(event.target);
  }, true);
  document.addEventListener("mouseup", () => {
    if (!clickingOutside) return;
    clickingOutside = false;
    setTimeout(() => {
      if (!field.contains(document.activeElement)) finishEdit(true);
    }, 0);
  }, true);
  field.addEventListener("focusout", event => {
    if (!clickingOutside && !field.contains(event.relatedTarget)) finishEdit(true);
  });
  field.onkeydown = event => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      stepUnits(event.key === "ArrowUp" ? 1 : -1);
    }
    if (event.key === "Enter" && event.target !== usd) return;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      finishEdit(event.key === "Enter");
      edit.focus({ preventScroll: true });
    }
  };

  function renderDay() {
    const time = parseDay(snapshot.date);
    renderDate(time);
    renderValue(units);
    document.querySelector("#wallet-market").innerHTML = market();
    renderOffers();
    if (dailyBest.size) renderGraph(dailyBest, time);
  }

  function chooseDay(time) {
    setSnapshot(dates.get(time));
    renderDay();
    refreshMap();
    const url = new URL(location.href);
    if (snapshot === latest) url.searchParams.delete("date");
    else url.searchParams.set("date", snapshot.date);
    history.replaceState(null, "", url);
    if (pageLanguage) document.querySelector("#language").href = localPage(nextLanguage);
  }

  renderDay();
  loadHistory().then(days => {
    // Calendar: seven days back. Chart: up to 30 days ending on that selection.
    for (const [time, day] of days) {
      if (time >= anchor || time < anchor - 36 * dayMs) continue;
      const rates = Object.values(day.quotes ?? {}).map(q => q?.buy).filter(isRate);
      if (!rates.length) continue;
      dailyBest.set(time, Math.max(...rates));
      if (time < anchor - 7 * dayMs) continue;
      const exchangers = latest.exchangers.map(row => {
        const quote = day.quotes?.[row.id];
        return { ...row, status: isRate(quote?.buy) ? "ok" : "missing",
          buy: quote?.buy, sell: quote?.sell, buy_estimated: quote?.buy_estimated };
      });
      if (exchangers.some(hasQuote)) dates.set(time, { date: day.date, market: { mid: day.market_mid }, exchangers });
    }
    dailyBest.set(anchor, best.buy);
    const requestedDay = parseDay(params.get("date"));
    if (dates.has(requestedDay)) chooseDay(requestedDay);
    else {
      renderDate(anchor);
      renderGraph(dailyBest, anchor);
    }
  }).catch(() => {
    document.querySelector(".best-plot").textContent = labels.historyError;
    document.querySelectorAll(".chart-window button").forEach(button => button.disabled = true);
  });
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
  const response = await fetch(new URL(`../data/${file}.json`, import.meta.url), { cache: "no-cache" });
  if (!response.ok) throw new Error(response.status);
  return response.json();
}

let historyRequest;
function loadHistory() {
  historyRequest ??= read("history").then(data =>
    new Map(data.days.map(day => [parseDay(day.date), day])
      .filter(([time]) => Number.isFinite(time)).sort((a,b) => a[0]-b[0]))
  ).catch(error => {
    historyRequest = null;
    throw error;
  });
  return historyRequest;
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
      days ??= await loadHistory();
      if (dialog.open) draw();
    } catch {
      chart.clear(labels.historyError);
    }
  });
}

function setupMap() {
  const MapView = theme === "wallet" ? WalletMap : BranchMap;
  const map = new MapView({
    t, format, dateLabel, isFresh: () => fresh, getSnapshotDate: () => parseDay(snapshot.date),
  });
  const ranks = new Map();
  const mapSection = document.querySelector("#map");
  function filterMap(data) {
    ranks.clear();
    quotes.forEach((row, i) => ranks.set(row.id, i + 1));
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
  if (theme === "wallet") return () => {
    results = rows;
    filterMap(rows);
  };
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

function setSnapshot(data) {
  snapshot = data;
  rows = snapshot.exchangers.toSorted((a,b) =>
    (hasQuote(b) ? b.buy : 0) - (hasQuote(a) ? a.buy : 0));
  quotes = rows.filter(hasQuote);
  best = quotes[0];
  fresh = snapshot.date === todayInMalaysia();
  date = dateLabel(parseDay(snapshot.date), true);
}

async function start() {
  if (!version) {
    root.innerHTML = gallery();
    return;
  }
  if (!root.firstElementChild) root.textContent = labels.loading;
  try {
    setSnapshot(await read("latest"));
  } catch {
    if (!root.firstElementChild) root.innerHTML = `<main>${labels.latestError} ${galleryLink}</main>`;
    return;
  }
  if (!best) {
    root.innerHTML = `<main>${labels.noQuotes} ${galleryLink}</main>`;
    return;
  }
  const pages = { overview, terminal, wallet, settlement, explorer };
  root.innerHTML = pages[theme]() + (theme === "wallet" ? "" : `<footer class="frame">
    <div><b>BUY</b> ${labels.buyDescription} <b>SELL</b> ${labels.sellDescription}</div>
    <p>${labels.disclaimer}</p>
    <div class="links"><a href="./?lang=${language}">${icon("grid")} ${labels.gallery}</a>
    <button data-history="">${icon("trend")} ${labels.history}</button>${telegram}</div>
  </footer>`);
  root.querySelectorAll("button.show").forEach(button => {
    button.ariaLabel = t("showBranches", { name: rows.find(row => row.id === button.dataset.map).name });
  });
  setupCalculator();
  const refreshMap = setupMap();
  if (theme === "wallet") setupWallet(refreshMap);
  setupCharts();
  if (location.hash === "#map") document.querySelector("#map").scrollIntoView({ block: "center" });
}

root.addEventListener("click", event => {
  const link = event.target.closest("#language");
  if (!link) return;
  try {
    localStorage.setItem(storageKey, nextLanguage);
  } catch {
    if (pageLanguage) {
      const fallback = localPage(nextLanguage);
      fallback.searchParams.set("lang", nextLanguage);
      link.href = fallback;
    }
  }
  if (pageLanguage) return;
  const url = new URL(location.href);
  url.searchParams.set("lang", nextLanguage);
  location.assign(url);
});
if (pageLanguage && language !== pageLanguage) {
  const target = localPage(language);
  if (language === "en") target.searchParams.set("lang", "en");
  location.replace(target);
} else {
  start();
}
