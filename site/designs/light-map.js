import { loadAsset } from "../shared.js";

// Leaflet still handles navigation and the rate pins. Only the base tiles use canvas.
export async function lightTiles() {
  const [source] = await Promise.all([
    fetch("https://tiles.openfreemap.org/planet", { signal: AbortSignal.timeout(6000) })
      .then(response => response.json()),
    loadAsset("https://cdn.jsdelivr.net/npm/protomaps-leaflet@5.1.0/dist/protomaps-leaflet.js",
      "sha384-pAKrddYWxjFAIJwatOtmmtq9ebz3ZwluHCEg3pqOMpOporUofLqz/l5hs+0LAWaH"),
  ]);
  if (!source.tiles?.[0]) throw new Error("Missing vector tile URL");
  const p = window.protomapsL;
  const road = (classes, minzoom, size) => {
    const width = zoom => size * Math.pow(1.48, zoom - 15);
    const stroke = (color, extra) => ({
      dataLayer: "transportation", minzoom,
      filter: (_, feature) => classes.includes(feature.props.class),
      symbolizer: new p.LineSymbolizer({
        color, width: zoom => Math.min(56, width(zoom)) + extra, lineJoin: "round", lineCap: "round",
      }),
    });
    return [stroke("#dededc", 1.6), stroke("#ffffff", 0)];
  };
  const text = { labelProps: ["name:latin", "name"], stroke: "#ffffff", width: 1.5 };
  return p.leafletLayer({
    url: source.tiles[0], maxDataZoom: source.maxzoom, maxZoom: 20,
    attribution: '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>',
    backgroundColor: "#efefed",
    paintRules: [
      { dataLayer: "landcover", symbolizer: new p.PolygonSymbolizer({ fill: "#e7e9e6" }) },
      { dataLayer: "water", symbolizer: new p.PolygonSymbolizer({ fill: "#c9d5d8" }) },
      { dataLayer: "waterway", symbolizer: new p.LineSymbolizer({ color: "#c5d2d6", width: 1.5 }) },
      { dataLayer: "building", minzoom: 14,
        symbolizer: new p.PolygonSymbolizer({ fill: "#e8e8e5", stroke: "#dededc", width: .7 }) },
      ...road(["service", "living_street"], 15, 2),
      ...road(["minor", "residential", "unclassified"], 13, 3.5),
      ...road(["tertiary", "secondary"], 11, 5),
      ...road(["primary", "trunk", "motorway"], 5, 7),
    ],
    labelRules: [
      {
        dataLayer: "place", minzoom: 5,
        filter: (zoom, feature) => ["city", "town"].includes(feature.props.class)
          || (zoom >= 13 && feature.props.class === "suburb"),
        symbolizer: new p.CenteredTextSymbolizer({ ...text, font: "500 15px Arial", fill: "#545657" }),
      },
      {
        dataLayer: "transportation_name", minzoom: 13,
        filter: (zoom, feature) => zoom >= 16 || ["primary", "secondary", "trunk"].includes(feature.props.class),
        symbolizer: new p.LineLabelSymbolizer({
          ...text, font: "12px Arial", fill: "#818284", repeatDistance: 380,
        }),
      },
    ],
  });
}
