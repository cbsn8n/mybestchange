import { dayMs, historyWindow, icon, isRate, isoDay, node } from "../shared.js";

// Both floating panels close on outside clicks, focus leaving the panel, or Escape.
function panel(trigger, body, open) {
  function close(restore = false) {
    body.hidden = true;
    trigger.ariaExpanded = "false";
    if (restore) trigger.focus({ preventScroll: true });
  }
  trigger.onclick = () => {
    if (!body.hidden) return close();
    trigger.ariaExpanded = "true";
    body.hidden = false;
    open();
  };
  const outside = event => {
    if (!body.hidden && !body.contains(event.target) && !trigger.contains(event.target)) close();
  };
  document.addEventListener("pointerdown", outside);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", event => {
    if (!body.hidden && event.key === "Escape") close(true);
  });
  return close;
}

export function setupSort(labels, options, update) {
  const trigger = document.querySelector("#sort-offers");
  const menu = document.querySelector("#sort-list");
  const close = panel(trigger, menu, () => menu.querySelector('[aria-checked="true"]').focus({ preventScroll: true }));
  function choose(key) {
    trigger.ariaLabel = labels.sortBy + " · " + labels[key];
    trigger.classList.toggle("sorted", key !== "byBuy");
    for (const button of menu.children) button.ariaChecked = String(button.value === key);
  }
  for (const key of Object.keys(options)) {
    const button = node("button", "", labels[key]);
    button.value = key;
    button.setAttribute("role", "menuitemradio");
    button.append(icon("tick"));
    button.onclick = () => {
      choose(key);
      close(true);
      update(key);
    };
    menu.append(button);
  }
  menu.onkeydown = event => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    const buttons = [...menu.children];
    buttons.at((buttons.indexOf(event.target) + step) % buttons.length).focus();
  };
  choose("byBuy");
}

export function setupCalendar(dates, locale, labels, onChange) {
  const trigger = document.querySelector("#quote-day");
  const calendar = document.querySelector("#day-calendar");
  const fmt = options => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
  const full = fmt({ day: "numeric", month: "long", year: "numeric" });
  const monthYear = fmt({ month: "long", year: "numeric" });
  const weekday = fmt({ weekday: "short" });
  let selected;
  const close = panel(trigger, calendar, () => {
    draw(selected);
    calendar.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  });

  function draw(time) {
    const date = new Date(time);
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    const nav = node("div", "cal-nav");
    function arrow(label, target, allowed) {
      const button = node("button");
      button.append(icon("chevron"));
      button.ariaLabel = label;
      button.disabled = !allowed;
      button.onclick = () => {
        draw(target);
        calendar.querySelector(".cal-grid button:enabled").focus({ preventScroll: true });
      };
      return button;
    }
    const available = [...dates.keys()];
    nav.append(arrow(labels.previousMonth, start - dayMs, available.some(t => t < start)),
      node("b", "", monthYear.format(start)), arrow(labels.nextMonth, end, available.some(t => t >= end)));
    const grid = node("div", "cal-grid");
    for (let i = 0; i < 7; i++) grid.append(node("span", "", weekday.format(Date.UTC(2024, 0, 1 + i))));
    for (let d = start; d < end; d += dayMs) {
      const button = node("button", "", new Date(d).getUTCDate());
      if (d === start) button.style.gridColumnStart = new Date(d).getUTCDay() || 7;
      button.ariaLabel = full.format(d);
      button.ariaPressed = String(selected === d);
      button.disabled = !dates.has(d);
      button.onclick = () => { close(true); onChange(d); };
      grid.append(button);
    }
    calendar.replaceChildren(nav, grid);
  }
  return time => {
    selected = time;
    trigger.textContent = full.format(time).replace(/\s+г\.$/, "");
    trigger.ariaLabel = labels.snapshot + " · " + trigger.textContent;
    trigger.disabled = dates.size < 2;
  };
}

export function setupBestChart(locale, labels, format) {
  const chart = document.querySelector(".best-plot");
  const tabs = document.querySelectorAll(".chart-window button");
  const dayLabel = new Intl.DateTimeFormat(locale, { timeZone: "UTC", day: "numeric", month: "short" });
  let period = 7;
  let records;
  let end;
  for (const tab of tabs) {
    tab.disabled = true;
    tab.onclick = () => {
      period = Number(tab.value);
      draw();
    };
  }

  function draw() {
    for (const tab of tabs) tab.ariaPressed = String(period === Number(tab.value));
    const series = historyWindow(records, end, period);
    const rates = series.map(([, rate]) => rate).filter(isRate);
    if (!rates.length) {
      chart.textContent = labels.historyEmpty;
      return;
    }
    const low = Math.min(...rates);
    const high = Math.max(...rates);
    const span = Math.max(.002, high - low);
    // Leave space around the extrema and round outward to readable grid values.
    const scale = span >= .01 ? 1000 : 10000;
    const max = Math.ceil(((high + low) / 2 + span * .62) * scale) / scale;
    const min = Math.floor(((high + low) / 2 - span * .62) * scale) / scale;
    const lines = [];
    const points = [];
    let segment = [];
    for (const [i, [time, value]] of series.entries()) {
      if (!isRate(value)) { segment = []; continue; }
      if (!segment.length) lines.push(segment);
      const x = series.length === 1 ? 50 : i * 100 / (series.length - 1);
      const y = (max - value) / (max - min) * 100;
      segment.push({ x, y });
      points.push({ x, y, value, time });
    }
    const shapes = lines.filter(line => line.length > 1).map(line => {
      const path = "M" + line.map(({ x, y }) => x + " " + y).join(" L");
      return `<path d="${path} L${line.at(-1).x} 100 H${line[0].x}Z" fill="url(#buy-fill)"/>
        <path d="${path}" fill="none" stroke="currentColor" stroke-width="2.75"
          stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
    }).join("");
    chart.innerHTML = `<div class="plot-y">${[max, (max + min) / 2, min].map(v => `<span>${format(v)}</span>`).join("")}</div>
      <div class="plot-line"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="buy-fill" x2="0" y2="1">
          <stop stop-color="#7951eb" stop-opacity=".28"/><stop offset="1" stop-color="#7951eb" stop-opacity=".02"/>
        </linearGradient></defs>${shapes}</svg></div><div class="plot-x"></div>`;
    const plot = chart.querySelector(".plot-line");
    const axis = chart.querySelector(".plot-x");
    const ticks = Math.min(4, series.length);
    for (let i = 0; i < ticks; i++) {
      const index = Math.round(i * (series.length - 1) / Math.max(1, ticks - 1));
      const stamp = node("time", "", dayLabel.format(series[index][0]));
      stamp.dateTime = isoDay(series[index][0]);
      stamp.style.left = (ticks === 1 ? 50 : index * 100 / (series.length - 1)) + "%";
      axis.append(stamp);
    }
    for (const point of points) {
      const dot = node("span", "plot-dot");
      dot.tabIndex = 0;
      dot.style.width = `min(20px, ${100 / series.length}%)`;
      dot.style.left = point.x + "%";
      dot.style.top = point.y + "%";
      dot.append(node("span", "", dayLabel.format(point.time) + " · " + format(point.value)));
      dot.classList.toggle("near-end", point.x > 74);
      dot.classList.toggle("near-start", point.x < 26);
      plot.append(dot);
    }
  }
  return (data, time) => {
    records = data;
    end = time;
    for (const tab of tabs) tab.disabled = false;
    draw();
  };
}
