import { graphic, historyWindow, isRate, loadAsset, node } from "./shared.js";

const palette = [
  "#167451", "#315bc5", "#a74723", "#7951a9", "#8b6615", "#af346b",
  "#237487", "#497728", "#a53545", "#435f79", "#966a3c", "#385f51",
];
let library;

export function dateRange(days, snapshotDate, period) {
  const latest = [...days.keys()].at(-1);
  const anchor = Number.isFinite(snapshotDate) ? Math.max(snapshotDate, latest ?? snapshotDate) : latest;
  return historyWindow(days, anchor, period);
}

export function sparkline(days, anchor, id, label, empty) {
  const values = historyWindow(days, anchor, 30).map(([, day]) => day?.quotes?.[id]?.buy);
  const plotted = values.filter(isRate);
  if (!plotted.length) return node("span", "spark-empty", empty);

  const svg = graphic("svg");
  svg.setAttribute("class", "spark");
  svg.setAttribute("viewBox", "0 0 60 22");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  const min = Math.min(...plotted);
  const max = Math.max(...plotted);
  let pathData = "";
  let continuation = false;
  values.forEach((value, i) => {
    if (!isRate(value)) {
      continuation = false;
      return;
    }
    const x = values.length === 1 ? 30 : 3 + 54 * i / (values.length - 1);
    const y = min === max ? 11 : 19 - 16 * (value - min) / (max - min);
    pathData += `${continuation ? "L" : "M"}${x} ${y} `;
    continuation = true;
    const dot = graphic("circle");
    dot.setAttribute("cx", x);
    dot.setAttribute("cy", y);
    dot.setAttribute("r", "1.65");
    dot.setAttribute("fill", "currentColor");
    svg.append(dot);
  });
  const path = graphic("path");
  path.setAttribute("d", pathData);
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("fill", "none");
  svg.prepend(path);
  return svg;
}

export function overviewSeries(range, rows, t) {
  const exchangers = new Map(rows.map((row) => [row.id, row.name]));
  for (const [, day] of range) {
    for (const id of Object.keys(day?.quotes ?? {})) {
      if (!exchangers.has(id)) exchangers.set(id, id);
    }
  }
  const ids = [...exchangers.keys()].sort();
  return [
    { id: "market", label: t("market"), color: "#344740", dashed: true, read: (day) => ({ rate: day?.market_mid }) },
    ...[...exchangers].map(([id, label]) => ({
      id, label, color: palette[ids.indexOf(id) % palette.length],
      read: (day) => ({ rate: day?.quotes?.[id]?.buy, estimated: day?.quotes?.[id]?.buy_estimated }),
    })),
  ];
}

export function quoteSeries(id, t) {
  return [
    { id: "buy", label: t("buy"), color: palette[0], read: (day) => ({
      rate: day?.quotes?.[id]?.buy, estimated: day?.quotes?.[id]?.buy_estimated,
    }) },
    { id: "sell", label: t("sell"), color: palette[1], read: (day) => ({ rate: day?.quotes?.[id]?.sell }) },
  ];
}

export class RateChart {
  constructor(canvas, legend, message) {
    this.canvas = canvas;
    this.legend = legend;
    this.message = message;
    this.hiddenSeries = new Set();
    this.version = 0;
  }

  clear(text = "") {
    this.version += 1;
    this.chart?.destroy();
    this.chart = null;
    this.legend.replaceChildren();
    this.canvas.hidden = true;
    this.message.hidden = !text;
    this.message.textContent = text;
  }

  async render(range, series, { t, dateLabel, format, locale }) {
    const datasets = series.map(({ id, label, color, dashed, read }) => {
      const points = range.map(([, day]) => read(day));
      return {
        id, label, borderColor: color, backgroundColor: color,
        data: points.map(({ rate }) => isRate(rate) ? rate : null),
        estimated: points.map(({ estimated }) => estimated),
        borderDash: dashed ? [5, 4] : [],
        borderWidth: dashed ? 2.3 : 1.8,
        pointRadius: range.length <= 60 ? 2.7 : 1.7,
        pointHoverRadius: 5,
        spanGaps: false,
        hidden: this.hiddenSeries.has(id),
        order: dashed ? 1 : 0,
      };
    }).filter((dataset) => dataset.data.some(isRate));

    if (!datasets.length) {
      this.clear(t("historyEmpty"));
      return;
    }

    this.clear(t("historyLoading"));
    const version = this.version;
    library ??= loadAsset(
      "https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.js",
      "sha384-4W8gMhOYqk0FPg9sAMkb3g/P2fXtzbUyDUUgMlA1EEig8z/U/13EYUjErc1H382b",
    );

    try {
      await library;
      if (version !== this.version) return;
      this.canvas.hidden = false;
      this.message.hidden = true;
      const tickStride = Math.max(1, Math.ceil(range.length / (this.canvas.parentElement.clientWidth < 480 ? 4 : 8)));
      this.chart = new window.Chart(this.canvas, {
        type: "line",
        data: { labels: range.map(([day]) => dateLabel(day)), datasets },
        options: {
          locale,
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => dateLabel(range[items[0].dataIndex][0], true),
                label: ({ dataset, dataIndex, raw }) => {
                  const mark = dataset.estimated[dataIndex] ? "≈" : "";
                  return `${dataset.label} · ${mark}${format(raw)}`;
                },
              },
            },
          },
          scales: {
            x: {
              offset: true,
              grid: { display: false },
              ticks: { autoSkip: false, maxRotation: 0, callback: (i) => (
                i % tickStride === 0 ? dateLabel(range[i][0]) : null
              ) },
            },
            y: {
              grace: "12%",
              grid: { color: "#e5ebe3" },
              ticks: { maxTicksLimit: 6 },
            },
          },
        },
      });
      this.renderLegend(datasets);
    } catch (error) {
      if (version === this.version) this.clear(t("historyError"));
      console.warn("Rate chart:", error);
    }
  }

  renderLegend(datasets) {
    this.legend.replaceChildren(...datasets.map((series, index) => {
      const button = node("button", "", series.label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(!series.hidden));
      const swatch = node("span", `series-swatch${series.borderDash.length ? " dashed" : ""}`);
      swatch.style.setProperty("--series", series.borderColor);
      swatch.setAttribute("aria-hidden", "true");
      button.prepend(swatch);
      button.addEventListener("click", () => {
        const visible = this.chart.isDatasetVisible(index);
        if (visible) this.hiddenSeries.add(series.id);
        else this.hiddenSeries.delete(series.id);
        this.chart.setDatasetVisibility(index, !visible);
        this.chart.update();
        button.setAttribute("aria-pressed", String(!visible));
      });
      return button;
    }));
  }
}
