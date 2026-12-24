import { BranchMap } from "../map.js?v=2";
import { externalLink, hasQuote, icon, node } from "../shared.js";
import { lightTiles } from "./light-map.js";

const width = 114;
const height = 54;
const coords = ({ branch }) => [branch.lat, branch.lng];

export class WalletMap extends BranchMap {
  async createTiles() {
    try {
      return await lightTiles();
    } catch (error) {
      console.warn("Using grayscale raster tiles:", error);
      return super.createTiles();
    }
  }

  createMarkers() {
    this.map.on("zoomend", () => this.drawPins());
    this.setupView();
    return window.L.layerGroup();
  }

  setupView() {
    const view = this.element.parentElement;
    const { t } = this.context;
    const button = node("button", "map-expand");
    const legend = node("div", "rate-key", t("bestRate"));
    view.append(button, legend);

    const update = () => {
      const expanded = document.fullscreenElement === view || view.classList.contains("expanded");
      button.ariaLabel = button.title = t(expanded ? "collapseMap" : "expandMap");
      button.replaceChildren(icon(expanded ? "collapse" : "expand"));
      if (expanded) this.map.scrollWheelZoom.enable();
      else this.map.scrollWheelZoom.disable();
      this.map.invalidateSize({ animate: false });
      if (this.openPopup?.isOpen()) this.openPopup.update();
    };
    button.onclick = async () => {
      if (document.fullscreenElement === view) return document.exitFullscreen();
      if (document.fullscreenEnabled && !view.classList.contains("expanded")) {
        try {
          await view.requestFullscreen();
          return;
        } catch { /* Embedded browsers can forbid native fullscreen. */ }
      }
      view.classList.toggle("expanded");
      update();
    };
    document.addEventListener("fullscreenchange", update);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && view.classList.contains("expanded")) button.click();
    });
    update();
  }

  renderMarkers() {
    this.updateText();
    if (!this.markers) return;
    this.map.closePopup();
    const branches = this.visibleBranches;
    if (this.selected && branches.length) {
      this.map.fitBounds(branches.map(coords), { padding: [width / 2 + 8, height + 12], maxZoom: 16, animate: false });
    } else {
      // Start in central KL. Fitting all of Selangor hides most of the city rates.
      const narrow = this.map.getSize().x < 600;
      this.map.setView(narrow ? [3.15, 101.706] : [3.143, 101.704], narrow ? 14 : 13, { animate: false });
    }
    this.drawPins();
  }

  rate(row) {
    return hasQuote(row) ? (row.buy_estimated ? "≈" : "") + this.context.format(row.buy) : "—";
  }

  setData(rows, ranks, fresh) {
    const rates = rows.filter(hasQuote).map(row => row.buy);
    this.highest = Math.max(...rates);
    super.setData(rows, ranks, fresh);
  }

  drawPins() {
    if (!this.markers) return;
    this.markers.clearLayers();
    // At street level split even branches sharing a mall's exact coordinates.
    // Keep the best quote at its real location and connect shifted pins to theirs.
    const groups = [];
    for (const item of this.visibleBranches) {
      const point = this.map.project(coords(item));
      const overlap = p => groups.find(({ anchor }) =>
        Math.abs(anchor.x - p.x) < width + 8 && Math.abs(anchor.y - p.y) < height + 9);
      const group = overlap(point);
      if (group && this.map.getZoom() < 18) {
        group.items.push(item);
        continue;
      }
      let anchor = point;
      if (group) {
        for (let i = 1; overlap(anchor); i++) {
          anchor = point.add([0, Math.ceil(i / 2) * (i % 2 ? 1 : -1) * (height + 15)]);
        }
        window.L.polyline([coords(item), this.map.unproject(anchor)], {
          color: "#7562ac", weight: 1.5, interactive: false, dashArray: "3 3",
        }).addTo(this.markers);
      }
      groups.push({ anchor, items: [item] });
    }
    for (const { anchor, items } of groups) this.addPin(items, this.map.unproject(anchor));
  }

  addPin(items, position) {
    const { row, branch } = items[0];
    const L = window.L;
    const pin = node("div", "rate-label");
    pin.append(node("span", "", row.name), node("strong", "", this.rate(row)));
    if (items.length > 1) {
      const more = node("button", "branch-count", "+" + (items.length - 1));
      more.ariaLabel = more.title = this.context.t("zoomBranches");
      L.DomEvent.disableClickPropagation(more);
      more.onkeydown = event => event.stopPropagation();
      more.onclick = () => this.map.setView(position, Math.min(18, this.map.getZoom() + 2));
      pin.append(more);
    }
    const top = hasQuote(row) && row.buy === this.highest;
    const w = top ? width : 98;
    const h = top ? height : 45;
    const label = [row.name, branch.name, this.rate(row), top ? this.context.t("bestRate") : ""]
      .filter(Boolean).join(" · ");
    const marker = L.marker(position, {
      title: label,
      icon: L.divIcon({
        className: top ? "rate-pin highest" : "rate-pin regular", html: pin,
        iconSize: [w, h], iconAnchor: [w / 2, h], popupAnchor: [0, -h],
      }),
    });
    marker.on("add", () => marker.getElement().setAttribute("aria-label", label));
    const narrow = this.map.getSize().x < 430;
    marker.bindPopup(() => this.popup(row, branch), {
      maxWidth: 290, autoPanPaddingTopLeft: [12, narrow ? 64 : 14],
      autoPanPaddingBottomRight: [narrow ? 12 : 66, 46],
    });
    marker.addTo(this.markers);
  }

  popup(row, branch) {
    const { t, dateLabel, getSnapshotDate } = this.context;
    const content = node("div", "pin-popup");
    const address = node("div", "pin-address");
    const query = encodeURIComponent(`${row.name} ${branch.address}`);
    const maps = externalLink("", `https://www.google.com/maps/search/?api=1&query=${query}`, "pin-link");
    maps.ariaLabel = maps.title = t("googleMaps");
    maps.append(icon("pin"));
    const location = branch.address.includes(branch.name) ? branch.address : `${branch.name} · ${branch.address}`;
    address.append(node("span", "", location), maps);
    content.append(node("h3", "", row.name), address);
    if (hasQuote(row)) {
      const price = node("div", "pin-price");
      const rate = node("strong", "", this.rate(row));
      if (row.buy_estimated) rate.title = t("buyEstimated");
      const date = node("time", "", dateLabel(getSnapshotDate(), true));
      price.append(rate, node("span", "", "MYR"), date);
      content.append(price, node("div", "pin-note", t("popupNote")));
    } else {
      content.append(node("div", "pin-note", t("noRate")));
    }
    return content;
  }
}
