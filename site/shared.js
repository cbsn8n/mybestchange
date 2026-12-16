export const dayMs = 86_400_000;

export function parseDay(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(date);
  return Number.isFinite(time) && isoDay(time) === date ? time : NaN;
}

export function isoDay(time) {
  return new Date(time).toISOString().slice(0, 10);
}

export function todayInMalaysia() {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((entry) => entry.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isRate(value) {
  return Number.isFinite(value) && value > 0;
}

export function hasQuote(row) {
  return row.status === "ok" && isRate(row.buy);
}

export function node(tag, className = "", value = "") {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = value;
  return el;
}

export function graphic(tag) {
  return document.createElementNS("http://www.w3.org/2000/svg", tag);
}

export function icon(name) {
  const svg = graphic("svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = graphic("use");
  use.setAttribute("href", `#${name}`);
  svg.append(use);
  return svg;
}

export function loadAsset(url, integrity, tag = "script") {
  return new Promise((resolve, reject) => {
    const asset = document.createElement(tag);
    asset.integrity = integrity;
    asset.crossOrigin = "anonymous";
    asset.addEventListener("load", resolve, { once: true });
    asset.addEventListener("error", reject, { once: true });
    if (tag === "link") {
      asset.rel = "stylesheet";
      asset.href = url;
    } else {
      asset.src = url;
    }
    document.head.append(asset);
  });
}

export function historyWindow(days, anchor, period) {
  if (!days.size || !Number.isFinite(anchor)) return [];
  const first = days.keys().next().value;
  const start = period ? Math.max(first, anchor - (period - 1) * dayMs) : first;
  const window = [];
  for (let date = start; date <= anchor; date += dayMs) {
    window.push([date, days.get(date)]);
  }
  return window;
}

export function externalLink(label, url, className = "") {
  const link = node("a", className, label);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}
