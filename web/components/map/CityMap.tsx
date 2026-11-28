"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AttributionControl,
  Map as MLMap,
  NavigationControl,
  setWorkerUrl,
  setWorkerCount,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { ColumnLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import type { Layer, PickingInfo } from "@deck.gl/core";
import {
  CITY_VIEW,
  LAYER_ORDER,
  LAYERS,
  resolveMapStyle,
  TYPE_TO_LAYER,
  type LayerKey,
} from "@/lib/geo/constants";
import type { CityData, PointSet, RecordRef } from "@/lib/data/types";
import { mapPadding } from "@/lib/geo/viewport";
import { toPointSet } from "@/lib/data/load";
import { fmt, hexFullMax, type YearRange } from "@/lib/data/stats";

export type ViewMode = "columns" | "records";

export type CameraCommand =
  | { kind: "city"; nonce: number }
  | { kind: "bounds"; bbox: [number, number, number, number]; nonce: number }
  | { kind: "point"; position: [number, number]; nonce: number };

interface Props {
  data: CityData | null;
  focused: boolean;
  onUnavailable: () => void;
  active: Record<LayerKey, boolean>;
  range: YearRange;
  mode: ViewMode;
  selectedNeighborhood: number | null;
  compareNeighborhood: number | null;
  permits: PointSet | null;
  selectedRecord: RecordRef | null;
  camera: CameraCommand;
  onSelectNeighborhood: (index: number | null) => void;
  onSelectRecord: (ref: RecordRef | null) => void;
}

interface Segment {
  position: [number, number, number];
  elevation: number;
  layer: LayerKey;
  cell: number;
}

interface HoverInfo {
  x: number;
  y: number;
  title: string;
  lines: { color?: string; text: string }[];
}

/** Tallest column in metres. Heights encode record counts - they are not building heights. */
const MAX_COLUMN_M = 2200;
// permits at the base so the three vacancy-related layers stay visible on top
const STACK_ORDER: LayerKey[] = ["permit", "demolition", "rehab", "vacant"];

const emptyPoints = (layer: LayerKey) =>
  toPointSet(layer, {
    lon: [],
    lat: [],
    date: [],
    address: [],
    blocklot: [],
    id: [],
  });
const EMPTY_MAP: Pick<CityData, "hex" | "neighborhoods" | "points"> = {
  hex: { radiusMeters: 160, cells: [], rows: [] },
  neighborhoods: { type: "FeatureCollection", features: [] },
  points: {
    vacant: emptyPoints("vacant"),
    rehab: emptyPoints("rehab"),
    demolition: emptyPoints("demolition"),
  },
};

export default function CityMap(props: Props) {
  const {
    data: loadedData,
    focused,
    active,
    range,
    mode,
    selectedNeighborhood,
    compareNeighborhood,
    permits,
    selectedRecord,
    camera,
  } = props;
  const data = loadedData ?? EMPTY_MAP;
  const container = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<[number, number]>([1200, 800]);
  const coarse = useRef(false);
  const mapRef = useRef<MLMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const callbacks = useRef(props);
  callbacks.current = props;

  const [ready, setReady] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [mapError, setMapError] = useState(false);

  // ---- map bootstrap (once)
  useEffect(() => {
    let cancelled = false;
    let map: MLMap | null = null;

    // v6 looks for its worker next to import.meta.url, which the bundler rewrites; see scripts/copy-maplibre-worker.mjs
    setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
    setWorkerCount(2);
    coarse.current = window.matchMedia("(pointer: coarse)").matches;
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      coarse.current ? 1.5 : 2,
    );

    resolveMapStyle().then(({ style, attribution }) => {
      if (cancelled || !container.current) return;
      try {
        map = new MLMap({
          container: container.current,
          style,
          ...CITY_VIEW,
          minZoom: 9.5,
          maxZoom: 18.5,
          maxPitch: 70,
          attributionControl: false,
          pixelRatio,
          canvasContextAttributes: { antialias: false },
        });
      } catch {
        setMapError(true);
        return;
      }
      const m = map;
      mapRef.current = m;
      // basemap hiccups (a missing tile, glyph or sprite) must never take the data layers down
      m.on("error", (e) => console.warn("[map]", e.error?.message ?? e));
      if (process.env.NODE_ENV !== "production")
        (window as unknown as { __map?: MLMap }).__map = m;
      m.addControl(
        new AttributionControl({
          compact: true,
          customAttribution: [
            "Records: Baltimore City DHCD · Open Baltimore",
            attribution,
          ]
            .filter(Boolean)
            .join(" · "),
        }),
        "bottom-right",
      );
      m.addControl(
        new NavigationControl({ visualizePitch: true }),
        "top-right",
      );

      const overlay = new MapboxOverlay({
        interleaved: false,
        layers: [],
        useDevicePixels: pixelRatio,
      });
      m.getCanvas().setAttribute("aria-describedby", "map-instructions");
      overlayRef.current = overlay;
      m.addControl(overlay);

      let hovered: number | null = null;
      m.on("load", () => {
        // under the basemap's labels when there is a basemap, on top otherwise
        const firstSymbol = m
          .getStyle()
          .layers.find((l) => l.type === "symbol")?.id;
        m.addSource("nbhd", {
          type: "geojson",
          data:
            callbacks.current.data?.neighborhoods ?? EMPTY_MAP.neighborhoods,
        });
        m.addLayer(
          {
            id: "nbhd-fill",
            type: "fill",
            source: "nbhd",
            paint: {
              "fill-color": [
                "case",
                ["boolean", ["feature-state", "selected"], false],
                "#4dd6e8",
                "#1a2a42",
              ],
              "fill-opacity": [
                "case",
                ["boolean", ["feature-state", "selected"], false],
                0.14,
                ["boolean", ["feature-state", "hover"], false],
                0.55,
                0.3,
              ],
            },
          },
          firstSymbol,
        );
        m.addLayer(
          {
            id: "nbhd-line",
            type: "line",
            source: "nbhd",
            paint: {
              "line-color": [
                "case",
                ["boolean", ["feature-state", "selected"], false],
                "#7be7f5",
                "#4dd6e8",
              ],
              "line-width": [
                "case",
                ["boolean", ["feature-state", "selected"], false],
                2.4,
                0.8,
              ],
              "line-opacity": [
                "case",
                ["boolean", ["feature-state", "selected"], false],
                0.95,
                0.34,
              ],
            },
          },
          firstSymbol,
        );
        setReady(true);
      });

      m.on("mousemove", "nbhd-fill", (e) => {
        const id = e.features?.[0]?.id as number | undefined;
        if (id === undefined || id === hovered) return;
        if (hovered !== null)
          m.setFeatureState({ source: "nbhd", id: hovered }, { hover: false });
        hovered = id;
        m.setFeatureState({ source: "nbhd", id }, { hover: true });
      });
      m.on("mouseleave", "nbhd-fill", () => {
        if (hovered !== null)
          m.setFeatureState({ source: "nbhd", id: hovered }, { hover: false });
        hovered = null;
      });

      // One click handler decides: a record point wins, otherwise the neighborhood under the cursor.
      m.on("click", (e) => {
        const picked = overlay.pickObject({
          x: e.point.x,
          y: e.point.y,
          radius: coarse.current ? 14 : 6,
        });
        if (
          picked?.layer?.id.startsWith("pts-") &&
          typeof picked.object === "number"
        ) {
          callbacks.current.onSelectRecord({
            layer: picked.layer.id.slice(4) as LayerKey,
            index: picked.object,
          });
          return;
        }
        if (!m.getLayer("nbhd-fill")) return;
        const column =
          picked?.layer?.id === "hex-columns"
            ? (picked.object as Segment)
            : null;
        const location = column
          ? m.project([column.position[0], column.position[1]])
          : e.point;
        const feature = m.queryRenderedFeatures(location, {
          layers: ["nbhd-fill"],
        })[0];
        callbacks.current.onSelectRecord(null);
        callbacks.current.onSelectNeighborhood(
          feature ? (feature.id as number) : null,
        );
      });

      m.on("zoom", () => setShowLabels(m.getZoom() >= 12.4));
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      overlayRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fit the map into the space around the controls, on phones and desktops.
  const firstCamera = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const immediate =
      firstCamera.current ||
      document.documentElement.dataset.keyboard === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    firstCamera.current = false;
    const duration = immediate ? 0 : 500;
    const padding = mapPadding(viewport[0], viewport[1], focused);
    // Reset persistent padding before fitBounds: fitBounds adds its own padding.
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    const pitch = mode === "columns" ? 50 : 30;
    if (camera.kind === "city") {
      map.fitBounds(
        [
          [-76.718, 39.21],
          [-76.525, 39.375],
        ],
        { padding, pitch, bearing: -14, maxZoom: 12, duration },
      );
    } else if (camera.kind === "bounds") {
      const [w, s, e, n] = camera.bbox;
      map.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { padding, pitch, maxZoom: 15.3, duration },
      );
    } else {
      map.flyTo({
        center: camera.position,
        zoom: 16.2,
        pitch,
        padding,
        duration,
      });
    }
  }, [camera, ready, viewport, focused]);

  useEffect(() => {
    if (!mapRef.current || !ready) return;
    const reduced =
      document.documentElement.dataset.keyboard === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    mapRef.current.easeTo({
      pitch: mode === "columns" ? 50 : 30,
      duration: reduced ? 0 : 250,
    });
  }, [mode, ready]);

  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(([entry]) => {
      mapRef.current?.resize();
      const width = Math.round(entry.contentRect.width),
        height = Math.round(entry.contentRect.height);
      setViewport((current) =>
        current[0] === width && current[1] === height
          ? current
          : [width, height],
      );
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  // ---- selected / compared neighborhood outline
  const highlighted = useRef<number[]>([]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    highlighted.current.forEach((id) =>
      map.setFeatureState({ source: "nbhd", id }, { selected: false }),
    );
    highlighted.current = [selectedNeighborhood, compareNeighborhood].filter(
      (v): v is number => v !== null,
    );
    highlighted.current.forEach((id) =>
      map.setFeatureState({ source: "nbhd", id }, { selected: true }),
    );
  }, [selectedNeighborhood, compareNeighborhood, ready]);

  // keep the GeoJSON source in sync if data is ever reloaded
  useEffect(() => {
    if (!ready) return;
    (mapRef.current?.getSource("nbhd") as GeoJSONSource | undefined)?.setData(
      data.neighborhoods,
    );
  }, [data.neighborhoods, ready]);

  // ---- hex columns
  const activeKey = LAYER_ORDER.filter((k) => active[k]).join(",");
  // Height scale uses the full time span of the active layers, so dragging the
  // timeline never rescales the columns.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fullMax = useMemo(
    () => hexFullMax(data.hex, active),
    [data.hex, activeKey],
  );

  const { segments, cellCounts } = useMemo(() => {
    const counts = new Map<number, Record<LayerKey, number>>();
    for (const [cell, type, year, n] of data.hex.rows) {
      const layer = TYPE_TO_LAYER[type];
      if (!active[layer] || year < range[0] || year > range[1]) continue;
      let entry = counts.get(cell);
      if (!entry)
        counts.set(
          cell,
          (entry = { vacant: 0, rehab: 0, demolition: 0, permit: 0 }),
        );
      entry[layer] += n;
    }
    const scale = MAX_COLUMN_M / fullMax;
    const out: Segment[] = [];
    counts.forEach((entry, cell) => {
      const [lon, lat] = data.hex.cells[cell];
      let base = 0;
      for (const layer of STACK_ORDER) {
        if (!entry[layer]) continue;
        const elevation = entry[layer] * scale;
        out.push({ position: [lon, lat, base], elevation, layer, cell });
        base += elevation;
      }
    });
    return { segments: out, cellCounts: counts };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.hex, activeKey, range[0], range[1], fullMax]);

  // ---- record points
  const pointIndices = useMemo(() => {
    const sets: Partial<Record<LayerKey, PointSet>> = {
      ...data.points,
      permit: permits ?? undefined,
    };
    const result: Partial<Record<LayerKey, number[]>> = {};
    for (const key of LAYER_ORDER) {
      const set = sets[key];
      if (!set || !active[key]) continue;
      const idx: number[] = [];
      for (let i = 0; i < set.length; i++)
        if (set.year[i] >= range[0] && set.year[i] <= range[1]) idx.push(i);
      result[key] = idx;
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.points, permits, activeKey, range[0], range[1]]);

  const labelData = useMemo(
    () => data.neighborhoods.features.map((f) => f.properties),
    [data.neighborhoods],
  );

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay || !ready) return;
    const sets: Partial<Record<LayerKey, PointSet>> = {
      ...data.points,
      permit: permits ?? undefined,
    };
    const layers: Layer[] = [];
    if (mode === "columns") {
      layers.push(
        new ColumnLayer<Segment>({
          id: "hex-columns",
          data: segments,
          diskResolution: 6,
          radius: data.hex.radiusMeters * 0.86,
          extruded: true,
          pickable: true,
          getPosition: (d) => d.position,
          getElevation: (d) => d.elevation,
          getFillColor: (d) => [...LAYERS[d.layer].color, 225],
          material: {
            ambient: 0.62,
            diffuse: 0.55,
            shininess: 22,
            specularColor: [40, 60, 80],
          },
          // Cell arrays change with the filters. Update counts immediately so
          // interpolation never makes records appear to move between places.
          onHover: (info: PickingInfo<Segment>) => {
            if (coarse.current) return;
            if (!info.object) return setHover(null);
            const entry = cellCounts.get(info.object.cell);
            if (!entry) return setHover(null);
            setHover({
              x: info.x,
              y: info.y,
              title: `Records in this small area · ${range[0]}–${range[1]}`,
              lines: LAYER_ORDER.filter((k) => active[k] && entry[k]).map(
                (k) => ({
                  color: LAYERS[k].hex,
                  text: `${fmt(entry[k])} ${LAYERS[k].short.toLowerCase()}`,
                }),
              ),
            });
          },
        }),
      );
    } else if (mode === "records") {
      // permits first (underneath), vacancy last (on top)
      for (const key of [...LAYER_ORDER].reverse()) {
        const set = sets[key];
        const indices = pointIndices[key];
        if (!set || !indices) continue;
        const [r, g, b] = LAYERS[key].color;
        if (!coarse.current)
          layers.push(
            new ScatterplotLayer<number>({
              id: `glow-${key}`,
              data: indices,
              getPosition: (i) => [set.lon[i], set.lat[i]],
              getRadius: 16,
              radiusMinPixels: 3,
              radiusMaxPixels: 26,
              getFillColor: [r, g, b, key === "permit" ? 14 : 34],
              updateTriggers: { getPosition: set },
            }),
          );
        layers.push(
          new ScatterplotLayer<number>({
            id: `pts-${key}`,
            data: indices,
            pickable: true,
            getPosition: (i) => [set.lon[i], set.lat[i]],
            getRadius: 5,
            radiusMinPixels: coarse.current ? 3 : key === "permit" ? 1.6 : 1.9,
            radiusMaxPixels: 9,
            // a dark rim keeps the dots legible against bright rooftops
            stroked: false,
            getLineColor: [6, 10, 20, 230],
            lineWidthMinPixels: 0,
            getFillColor: [r, g, b, key === "permit" ? 190 : 235],
            updateTriggers: { getPosition: set },
            onHover: (info: PickingInfo<number>) => {
              if (coarse.current) return;
              if (typeof info.object !== "number") return setHover(null);
              const i = info.object;
              setHover({
                x: info.x,
                y: info.y,
                title: set.address[i] ?? "Address not recorded",
                lines: [
                  {
                    color: LAYERS[key].hex,
                    text: `${LAYERS[key].dateLabel} ${set.date[i] ?? "date not recorded"}`,
                  },
                  { text: "Click for the full record" },
                ],
              });
            },
          }),
        );
      }
      if (selectedRecord) {
        const set = sets[selectedRecord.layer];
        if (set && selectedRecord.index < set.length) {
          layers.push(
            new ScatterplotLayer<number>({
              id: "selected-record",
              data: [selectedRecord.index],
              getPosition: (i) => [set.lon[i], set.lat[i]],
              radiusUnits: "pixels",
              getRadius: 11,
              stroked: true,
              filled: false,
              lineWidthMinPixels: 2,
              getLineColor: [255, 255, 255, 240],
            }),
          );
        }
      }
    }

    if (showLabels) {
      layers.push(
        new TextLayer({
          id: "nbhd-labels",
          data: labelData,
          getPosition: (d) => d.center,
          getText: (d) => d.name,
          getSize: 14,
          sizeMinPixels: 12,
          sizeMaxPixels: 16,
          getColor: [196, 214, 232, 215],
          fontFamily: "Inter, system-ui, sans-serif",
          fontWeight: 600,
          fontSettings: { sdf: true },
          outlineWidth: 3,
          outlineColor: [6, 10, 20, 235],
          maxWidth: 9,
          wordBreak: "break-word",
          characterSet: "auto",
          // labels share z=0 with the dots; without this they z-fight
          parameters: { depthCompare: "always" },
        }),
      );
    }
    overlay.setProps({
      layers,
      getCursor: ({ isHovering }) => (isHovering ? "pointer" : "grab"),
    });
  }, [
    ready,
    mode,
    segments,
    cellCounts,
    pointIndices,
    permits,
    selectedRecord,
    showLabels,
    labelData,
    data,
    active,
    range,
  ]);

  // drop stale tooltips when the scene changes under the cursor
  useEffect(
    () => setHover(null),
    [mode, activeKey, selectedNeighborhood, range],
  );

  return (
    <div className="absolute inset-0">
      {/* maplibre-gl.css forces position:relative on the container, so size it explicitly */}
      <div
        ref={container}
        className="h-full w-full"
        aria-label="Interactive map of Baltimore housing records"
      />
      {!ready && (
        <div className="map-loading" role="status">
          {mapError ? (
            <>
              <strong>The 3D map is not available in this browser.</strong>
              <span>You can still explore every place and number.</span>
              <button onClick={props.onUnavailable}>Explore places</button>
            </>
          ) : (
            <>
              <span className="loading-orbit" aria-hidden="true" />
              <span>Bringing Baltimore into view…</span>
            </>
          )}
        </div>
      )}
      {hover && !coarse.current && (
        <div
          className="glass pointer-events-none absolute z-20 max-w-64 rounded-lg px-3 py-2 text-xs"
          style={{
            left: Math.max(
              8,
              Math.min(
                hover.x + 14,
                (container.current?.clientWidth ?? 320) - 260,
              ),
            ),
            top: Math.max(
              8,
              Math.min(
                hover.y + 14,
                (container.current?.clientHeight ?? 400) - 140,
              ),
            ),
          }}
        >
          <div className="font-medium text-slate-100">{hover.title}</div>
          {hover.lines.map((line, i) => (
            <div
              key={i}
              className="mt-0.5 flex items-center gap-1.5 text-slate-300"
            >
              {line.color && (
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: line.color }}
                />
              )}
              {line.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export { MAX_COLUMN_M };
