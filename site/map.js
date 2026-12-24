import { externalLink, hasQuote, icon, loadAsset, node } from "./shared.js";

const leafletCDN = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/";
const unranked = Number.MAX_SAFE_INTEGER;

function rankClass(rank) {
  if (rank <= 3) return `rank-${rank}`;
  return rank === unranked ? "rank-na" : "rank-other";
}

export class BranchMap {
  constructor(context) {
    this.context = context;
    this.element = document.querySelector("#branch-map");
    this.message = document.querySelector("#map-message");
    this.controls = document.querySelector("#map-controls");
    this.legend = document.querySelector("#map-legend");
    this.selection = document.querySelector("#map-selection");
    this.selectionLabel = document.querySelector("#selected-branches");
    this.zoomIn = document.querySelector("#zoom-in");
    this.zoomOut = document.querySelector("#zoom-out");
    this.branches = [];
  }

  setData(rows, ranks, fresh) {
    this.branches = rows.flatMap((row) => {
      const rank = fresh ? ranks.get(row.id) ?? unranked : unranked;
      return (Array.isArray(row.branches) ? row.branches : [])
        .filter(({ lat, lng }) => Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180)
        .map((branch) => ({ row, branch, rank }));
    });
    this.renderMarkers();
  }

  show(row) {
    this.selected = row;
    this.renderMarkers();
    this.start();
  }

  start() {
    if (!this.loading) {
      this.loading = this.initialize();
      this.updateText();
    }
  }

  async initialize() {
    this.updateText();
    try {
      await Promise.all([
        loadAsset(`${leafletCDN}leaflet.css`, "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H", "link"),
        loadAsset(`${leafletCDN}leaflet.js`, "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH"),
      ]);
      const L = window.L;
      this.map = L.map(this.element, {
        scrollWheelZoom: false, zoomControl: false, attributionControl: true, maxZoom: 20,
      }).setView([3.139, 101.687], 12);
      this.map.attributionControl.setPrefix(false);
      this.markers = (await this.createMarkers()).addTo(this.map);
      this.map.on("popupopen", ({ popup }) => this.localizePopup(popup));
      this.map.on("zoomend", () => this.updateZoom());
      this.zoomIn.addEventListener("click", () => this.map.zoomIn());
      this.zoomOut.addEventListener("click", () => this.map.zoomOut());
      this.controls.hidden = false;
      this.updateZoom();
      this.renderMarkers();

      const tiles = await this.createTiles();
      tiles.on("tileerror", () => {
        if (!this.tilesLoaded) {
          this.tileError = true;
          this.updateText();
        }
      });
      tiles.on("tileload", () => {
        if (!this.tilesLoaded) {
          this.tilesLoaded = true;
          this.tileError = false;
          this.updateText();
        }
      });
      tiles.addTo(this.map);
    } catch (error) {
      this.failed = true;
      this.updateText();
      console.warn("Branch map:", error);
    }
  }

  createTiles() {
    return window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>',
      maxNativeZoom: 19,
      maxZoom: 20,
    });
  }

  async createMarkers() {
    await loadAsset(
      "https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js",
      "sha384-eXVCORTRlv4FUUgS/xmOyr66XBVraen8ATNLMESp92FKXLAMiKkerixTiBvXriZr",
    );
    return window.L.markerClusterGroup({
      animate: false,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      maxClusterRadius: 33,
      iconCreateFunction: (cluster) => this.clusterIcon(cluster),
    });
  }

  get visibleBranches() {
    return this.selected ? this.branches.filter(({ row }) => row.id === this.selected.id) : this.branches;
  }

  updateZoom() {
    this.zoomIn.disabled = this.map.getZoom() >= this.map.getMaxZoom();
    this.zoomOut.disabled = this.map.getZoom() <= this.map.getMinZoom();
  }

  clusterIcon(cluster) {
    const markers = cluster.getAllChildMarkers();
    const rank = Math.min(...markers.map((marker) => marker.options.rank));
    const count = cluster.getChildCount();
    const label = this.context.t("pinGroup", { count });
    const badge = node("span", "", count);
    badge.setAttribute("aria-label", label);
    badge.title = label;
    return window.L.divIcon({
      className: `map-cluster ${rankClass(rank)}`,
      html: badge,
      iconSize: [32, 32],
    });
  }

  renderMarkers() {
    this.updateText();
    if (!this.map || !this.markers) return;
    this.map.closePopup();
    this.markers.clearLayers();
    this.markers.addLayers(this.visibleBranches.map(({ row, branch, rank }) => {
      const label = `${row.name} · ${branch.name}`;
      const content = rank === unranked ? icon("pin") : node("span", "", rank);
      content.setAttribute("aria-hidden", "true");
      const marker = window.L.marker([branch.lat, branch.lng], {
        rank,
        title: label,
        alt: label,
        icon: window.L.divIcon({
          className: `map-pin ${rankClass(rank)}`,
          html: content,
          iconSize: [25, 25],
          popupAnchor: [0, -10],
        }),
      }).bindPopup(() => this.popup(row, branch));
      marker.on("add", () => marker.getElement()?.setAttribute("aria-label", label));
      return marker;
    }));

    if (this.markers.getBounds().isValid()) {
      this.map.fitBounds(this.markers.getBounds(), { padding: [15, 18], maxZoom: 15, animate: false });
    }
  }

  popup(row, branch) {
    const { t, format, dateLabel, getSnapshotDate, isFresh } = this.context;
    const content = node("div", "pin-popup");
    content.append(node("h3", "", `${row.name} · ${branch.name}`), node("p", "", branch.address));
    if (hasQuote(row)) {
      const approx = row.buy_estimated ? "≈" : "";
      const rate = node("strong", "", t("popupRate", { buy: t("buy"), rate: approx + format(row.buy) }));
      if (row.buy_estimated) rate.title = t("buyEstimated");
      const date = isFresh() ? "" : ` · ${dateLabel(getSnapshotDate(), true)}`;
      const line = node("p");
      line.append(rate, date);
      content.append(line, node("p", "", t("popupNote")));
    } else {
      content.append(node("p", "", t("noRate")));
    }
    const query = encodeURIComponent(`${row.name} ${branch.address}`);
    content.append(externalLink(t("googleMaps"), `https://www.google.com/maps/search/?api=1&query=${query}`));
    return content;
  }

  localizePopup(popup) {
    const close = popup.getElement()?.querySelector(".leaflet-popup-close-button");
    close?.setAttribute("aria-label", this.context.t("close"));
    if (close) close.title = this.context.t("close");
    this.openPopup = popup;
  }

  updateText() {
    const { t } = this.context;
    this.legend.hidden = Boolean(this.selected);
    this.selection.hidden = !this.selected;
    this.selectionLabel.textContent = this.selected ? t("selectedBranches", { name: this.selected.name }) : "";
    let key = "";
    if (this.failed) key = "mapError";
    else if (!this.map && this.loading) key = "mapLoading";
    else if (this.selected && !this.visibleBranches.length) key = "noExchangerBranches";
    else if (this.map && !this.branches.length) key = "noBranches";
    else if (this.tileError) key = "tileError";
    this.message.hidden = !key;
    this.message.textContent = key ? t(key, { name: this.selected?.name }) : "";
    this.markers?.refreshClusters?.();
    if (this.openPopup?.isOpen()) {
      this.openPopup.update();
      this.localizePopup(this.openPopup);
    }
  }
}
