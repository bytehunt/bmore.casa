"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  BarChart3,
  Boxes,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  CircleHelp,
  Compass,
  Eye,
  EyeOff,
  Focus,
  House,
  Layers3,
  MapPin,
  Paintbrush,
  Pause,
  Pickaxe,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import SearchBox, { type SearchHit } from "./SearchBox";
import RecordCard from "./RecordCard";
import ComparePanel from "./ComparePanel";
import Trends from "./Trends";
import OverlayDialog from "./OverlayDialog";
import type { CameraCommand, ViewMode } from "@/components/map/CityMap";
import {
  loadCityOverview,
  loadRecordPoints,
  loadPermits,
} from "@/lib/data/load";
import {
  describeRecord,
  fmt,
  fmtDate,
  layerSeries,
  sumRange,
  type YearRange,
} from "@/lib/data/stats";
import { neighborhoodCounts, neighborhoodCSV } from "@/lib/data/explore";
import type { CityData, PointSet, RecordRef } from "@/lib/data/types";
import { LAYER_ORDER, LAYERS, type LayerKey } from "@/lib/geo/constants";

const CityMap = dynamic(() => import("@/components/map/CityMap"), {
  ssr: false,
  loading: () => (
    <div className="map-loading">
      <span className="loading-orbit" aria-hidden="true" />
      Opening your map of Baltimore…
    </div>
  ),
});
const AboutModal = dynamic(() => import("./AboutModal"), { ssr: false });
const PANELS = [
  { key: "layers", label: "Layers", Icon: Layers3 },
  { key: "places", label: "Places", Icon: MapPin },
  { key: "years", label: "Years", Icon: CalendarDays },
  { key: "charts", label: "Charts", Icon: BarChart3 },
] as const;
type Panel = (typeof PANELS)[number]["key"];
type LoadState = "idle" | "loading" | "ready" | "error";
const DEFAULT_LAYERS = {
  vacant: true,
  rehab: true,
  demolition: true,
  permit: false,
};
const ICONS = {
  vacant: House,
  rehab: Paintbrush,
  demolition: Pickaxe,
  permit: ChartNoAxesCombined,
};
const EXPLAIN: Record<LayerKey, string> = {
  vacant:
    "The city marked a building as empty. This notice was still open when the data was saved.",
  rehab:
    "Permission to use or occupy a building that had an empty-building notice. It does not prove repairs were finished.",
  demolition:
    "A record of a building taken down by the city. Private demolitions are not included.",
  permit:
    "Permission to do building work. One building may have several permits. A permit does not mean the work is finished.",
};
const LEGEND = {
  vacant: "Empty notices",
  rehab: "Reuse permits",
  demolition: "Demolitions",
  permit: "Building permits",
};

export default function Explorer() {
  const [data, setData] = useState<CityData | null>(null);
  const [error, setError] = useState(false);
  const [dataRetry, setDataRetry] = useState(0);
  const [active, setActive] =
    useState<Record<LayerKey, boolean>>(DEFAULT_LAYERS);
  const [range, setRange] = useState<YearRange>([2004, 2026]);
  const [mode, setMode] = useState<ViewMode>("columns");
  const [neighborhood, setNeighborhood] = useState<number | null>(null);
  const [compare, setCompare] = useState(false);
  const [compareWith, setCompareWith] = useState<number | null>(null);
  const [record, setRecord] = useState<RecordRef | null>(null);
  const [permits, setPermits] = useState<PointSet | null>(null);
  const [permitStatus, setPermitStatus] = useState<LoadState>("idle");
  const [permitRetry, setPermitRetry] = useState(0);
  const [recordsStatus, setRecordsStatus] = useState<LoadState>("idle");
  const [camera, setCamera] = useState<CameraCommand>({
    kind: "city",
    nonce: 0,
  });
  const [panel, setPanel] = useState<Panel>("layers");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [help, setHelp] = useState(false);
  const [about, setAbout] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [metric, setMetric] = useState<LayerKey>("vacant");
  const [rankingMetric, setRankingMetric] = useState<LayerKey>("vacant");
  const [rate, setRate] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const nonce = useRef(0);
  const recordRequest = useRef<Promise<CityData["points"]> | null>(null);
  const cache = useRef(new Map<number, PointSet>());
  const panelBody = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    loadCityOverview()
      .then((value) => {
        if (!cancelled) {
          setData(value);
          setRange(value.summary.yearRange);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [dataRetry]);

  const ensureRecords = useCallback(() => {
    if (!data || recordRequest.current) return;
    setRecordsStatus("loading");
    const request = loadRecordPoints();
    recordRequest.current = request;
    request
      .then((points) => {
        setData((value) => (value ? { ...value, points } : value));
        setRecordsStatus("ready");
      })
      .catch(() => {
        recordRequest.current = null;
        setRecordsStatus("error");
      });
  }, [data]);
  useEffect(() => {
    if (mode === "records" && recordsStatus === "idle") ensureRecords();
  }, [mode, recordsStatus, ensureRecords]);
  useEffect(() => {
    setPermits(null);
    setPermitStatus("idle");
    if (neighborhood === null || !active.permit || mode !== "records") return;
    const cached = cache.current.get(neighborhood);
    if (cached) {
      setPermits(cached);
      setPermitStatus("ready");
      return;
    }
    let cancelled = false;
    setPermitStatus("loading");
    loadPermits(neighborhood)
      .then((value) => {
        cache.current.set(neighborhood, value);
        if (!cancelled) {
          setPermits(value);
          setPermitStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setPermitStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [neighborhood, active.permit, mode, permitRetry]);

  useEffect(() => {
    if (!playing || !data) return;
    if (range[1] >= data.summary.yearRange[1]) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(
      () => setRange(([start, end]) => [start, end + 1]),
      1100,
    );
    return () => clearTimeout(timer);
  }, [playing, range, data]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        [
          "Tab",
          "Enter",
          " ",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Escape",
        ].includes(event.key)
      )
        document.documentElement.dataset.keyboard = "true";
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        setFocused(false);
        setPlaying(false);
      }
    };
    const pointer = () => {
      document.documentElement.dataset.keyboard = "false";
    };
    const visibility = () => {
      if (document.hidden) setPlaying(false);
    };
    const resized = () => {
      if (window.matchMedia("(min-width: 900px)").matches) setSheetOpen(false);
    };
    document.addEventListener("keydown", keyboard, true);
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("keydown", keyboard, true);
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("resize", resized);
    };
  }, []);
  useEffect(() => {
    panelBody.current?.scrollTo({ top: 0 });
  }, [panel]);

  useEffect(() => {
    if (help || about) setPlaying(false);
  }, [help, about]);

  const openPanel = (next: Panel) => {
    setPanel(next);
    setFocused(false);
    if (window.matchMedia("(max-width: 899px)").matches) setSheetOpen(true);
  };
  const fly = useCallback(
    (index: number | null) => {
      if (!data) return;
      setCamera(
        index === null
          ? { kind: "city", nonce: ++nonce.current }
          : {
              kind: "bounds",
              bbox: data.neighborhoods.features[index].properties.bbox,
              nonce: ++nonce.current,
            },
      );
    },
    [data],
  );
  const selectNeighborhood = useCallback(
    (index: number | null) => {
      setNeighborhood(index);
      if (index === null) {
        setCompare(false);
        setCompareWith(null);
      } else {
        setCompareWith((value) => (value === index ? null : value));
      }
      setRecord(null);
      setSheetOpen(false);
      fly(index);
    },
    [fly],
  );
  useEffect(() => {
    if (!compare || !data || neighborhood === null || compareWith === null)
      return;
    const a = data.neighborhoods.features[neighborhood].properties.bbox,
      b = data.neighborhoods.features[compareWith].properties.bbox;
    setCamera({
      kind: "bounds",
      bbox: [
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[2], b[2]),
        Math.max(a[3], b[3]),
      ],
      nonce: ++nonce.current,
    });
  }, [compare, data?.neighborhoods, neighborhood, compareWith]);
  const onSearch = (hit: SearchHit) => {
    if (!data) return;
    if (hit.kind === "neighborhood") {
      selectNeighborhood(hit.index);
      return;
    }
    const set = hit.layer === "permit" ? permits : data.points[hit.layer];
    if (!set) return;
    setCompare(false);
    setNeighborhood(set.n[hit.index] >= 0 ? set.n[hit.index] : null);
    setRecord({ layer: hit.layer, index: hit.index });
    setMode("records");
    setActive((value) => ({ ...value, [hit.layer]: true }));
    setRange(data.summary.yearRange);
    setPlaying(false);
    setCamera({
      kind: "point",
      position: [set.lon[hit.index], set.lat[hit.index]],
      nonce: ++nonce.current,
    });
  };
  const series = useMemo(
    () =>
      data ? layerSeries(data.aggregates, data.summary, neighborhood) : null,
    [data?.aggregates, data?.summary, neighborhood],
  );
  const rows = useMemo(
    () => (data ? neighborhoodCounts(data, range) : []),
    [data?.aggregates, data?.neighborhoods, data?.summary, range],
  );
  const ranked = useMemo(
    () =>
      rows
        .filter((row) => !rate || (row.parcels ?? 0) >= 100)
        .map((row) => ({
          ...row,
          value: rate
            ? (row.counts[rankingMetric] * 1000) / row.parcels!
            : row.counts[rankingMetric],
        }))
        .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
    [rows, rankingMetric, rate],
  );
  const detail = useMemo(() => {
    if (!record || !data) return null;
    const set = record.layer === "permit" ? permits : data.points[record.layer];
    return set && record.index < set.length
      ? describeRecord(
          record,
          set,
          data.summary,
          data.neighborhoods.features.map((f) => f.properties),
        )
      : null;
  }, [record, data, permits]);
  const exportCSV = () => {
    if (!data) return;
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", neighborhoodCSV(data, range)], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `baltimore-neighborhoods-${range[0]}-${range[1]}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2500);
  };
  const setYears = (value: YearRange) => {
    setRange(value);
    setPlaying(false);
    setRecord(null);
  };
  const reset = () => {
    if (!data) return;
    setYears(data.summary.yearRange);
    setActive(DEFAULT_LAYERS);
    setCompare(false);
    setCompareWith(null);
    setMode("columns");
    selectNeighborhood(null);
  };
  const play = () => {
    if (!data) return;
    if (!playing && range[1] >= data.summary.yearRange[1])
      setRange([data.summary.yearRange[0], data.summary.yearRange[0]]);
    setPlaying(!playing);
  };
  const scope =
    neighborhood === null || !data
      ? "All Baltimore"
      : data.neighborhoods.features[neighborhood].properties.name;
  const allYears =
    !data ||
    (range[0] === data.summary.yearRange[0] &&
      range[1] === data.summary.yearRange[1]);
  const counts = Object.fromEntries(
    LAYER_ORDER.map((key) => [key, series ? sumRange(series, key, range) : 0]),
  ) as Record<LayerKey, number>;
  const enabled = LAYER_ORDER.filter((key) => active[key]);

  const layersPanel = (
    <>
      <div className="panel-intro">
        <span className="eyebrow">MAKE THE MAP YOURS</span>
        <h2>What would you like to see?</h2>
        <p>
          Each color tells a different part of the story. Tap a row to turn it
          on or off.
        </p>
      </div>
      <div className="layer-list">
        {LAYER_ORDER.map((key) => {
          const Icon = ICONS[key];
          return (
            <button
              key={key}
              className={`layer-row ${active[key] ? "selected" : ""}`}
              aria-pressed={active[key]}
              onClick={() => {
                setActive((value) => ({ ...value, [key]: !value[key] }));
                setRecord(null);
              }}
              style={{ "--layer": LAYERS[key].hex } as React.CSSProperties}
            >
              <span className="layer-symbol">
                <Icon size={21} />
              </span>
              <span className="layer-copy">
                <strong>{LAYERS[key].short}</strong>
                <span>{fmt(counts[key])} records</span>
              </span>
              <span className="layer-check" aria-hidden="true">
                {active[key] ? <Check size={15} /> : <span />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="scope-note">
        <MapPin size={15} />
        <span>
          Counts for <strong>{scope}</strong>
          <br />
          {range[0]}–{range[1]} · record dates
        </span>
      </div>
      <details className="explanation">
        <summary>What do these records mean?</summary>
        {LAYER_ORDER.map((key) => (
          <p key={key}>
            <strong style={{ color: LAYERS[key].hex }}>
              {LAYERS[key].short}.
            </strong>{" "}
            {EXPLAIN[key]}
          </p>
        ))}
        <p>
          These are saved city records, not live reports. A building can appear
          in more than one color.
        </p>
      </details>
    </>
  );
  const placesPanel = data && (
    <>
      <div className="panel-intro">
        <span className="eyebrow">GET TO KNOW A NEIGHBORHOOD</span>
        <h2>Every place has a story.</h2>
        <p>Tap the map or pick a name. The numbers will follow you.</p>
      </div>
      <label className="field-label">
        Choose a neighborhood
        <select
          value={neighborhood ?? ""}
          onChange={(event) =>
            selectNeighborhood(
              event.target.value === "" ? null : Number(event.target.value),
            )
          }
        >
          <option value="">All Baltimore</option>
          {data.neighborhoods.features.map(({ properties: p }) => (
            <option key={p.i} value={p.i}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {neighborhood !== null && (
        <div className="place-summary">
          <strong>{scope}</strong>
          <p>
            {fmt(data.neighborhoods.features[neighborhood].properties.parcels)}{" "}
            land parcels <span>(pieces of land)</span>
          </p>
          <dl>
            {LAYER_ORDER.map((key) => (
              <div key={key}>
                <dt>
                  <i style={{ background: LAYERS[key].hex }} />
                  {LAYERS[key].short}
                </dt>
                <dd>{fmt(counts[key])}</dd>
              </div>
            ))}
          </dl>
          <button
            className="text-button"
            onClick={() => {
              setCompare(!compare);
              setCompareWith(null);
            }}
          >
            {compare ? "Close comparison" : "Compare with another place"}
          </button>
        </div>
      )}
      {compare && neighborhood !== null ? (
        <ComparePanel
          data={data}
          a={neighborhood}
          b={compareWith}
          range={range}
          onB={setCompareWith}
        />
      ) : (
        <>
          <h3 className="section-label">Where are the most records?</h3>
          <label className="field-label">
            Show rankings for
            <select
              value={rankingMetric}
              onChange={(event) =>
                setRankingMetric(event.target.value as LayerKey)
              }
            >
              {LAYER_ORDER.map((key) => (
                <option key={key} value={key}>
                  {LAYERS[key].short}
                </option>
              ))}
            </select>
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={rate}
              onChange={(event) => setRate(event.target.checked)}
            />
            <span>Adjust for neighborhood size</span>
          </label>
          <div className="ranking-list">
            {ranked.slice(0, 8).map((row, index) => (
              <button
                key={row.i}
                className="ranking-row"
                onClick={() => selectNeighborhood(row.i)}
                aria-label={`Explore ${row.name}: ${fmt(row.value, rate ? 1 : 0)} ${rate ? "records per 1,000 parcels" : LAYERS[rankingMetric].short}`}
              >
                <span className="rank-number">{index + 1}</span>
                <span className="rank-body">
                  <span>
                    <span>{row.name}</span>
                    <strong>{fmt(row.value, rate ? 1 : 0)}</strong>
                  </span>
                  <span className="rank-track">
                    <i
                      style={{
                        transform: `scaleX(${ranked[0]?.value ? row.value / ranked[0].value : 0})`,
                        background: LAYERS[rankingMetric].hex,
                      }}
                    />
                  </span>
                </span>
              </button>
            ))}
          </div>
          <p className="small-note">
            {rate
              ? "Records for every 1,000 land parcels. Places with fewer than 100 parcels are left out."
              : "More records does not mean a place is better or worse. Each neighborhood has its own history."}
          </p>
        </>
      )}
    </>
  );
  const yearsPanel = data && series && (
    <>
      <div className="panel-intro">
        <span className="eyebrow">TAKE A LOOK THROUGH TIME</span>
        <h2>Choose the years.</h2>
        <p>
          Watch records appear as the years pass, or choose a smaller window.
        </p>
      </div>
      <div className="year-display">
        {range[0]}
        <span>to</span>
        {range[1]}
      </div>
      <div className="year-fields">
        <label className="field-label">
          From
          <select
            aria-label="From year"
            value={range[0]}
            onChange={(event) =>
              setYears([
                Number(event.target.value),
                Math.max(Number(event.target.value), range[1]),
              ])
            }
          >
            {series.years.map((year) => (
              <option key={year}>{year}</option>
            ))}
          </select>
        </label>
        <label className="field-label">
          To
          <select
            aria-label="To year"
            value={range[1]}
            onChange={(event) =>
              setYears([
                Math.min(Number(event.target.value), range[0]),
                Number(event.target.value),
              ])
            }
          >
            {series.years.map((year) => (
              <option key={year}>{year}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="year-actions">
        <button className="primary-button" onClick={play}>
          {playing ? <Pause size={18} /> : <Play size={18} />}
          {playing ? "Pause years" : "Play through years"}
        </button>
        <button
          className="icon-button"
          aria-label="Reset year range"
          onClick={() => setYears(data.summary.yearRange)}
        >
          <RotateCcw size={19} />
        </button>
      </div>
      <div className="preset-buttons">
        <button
          aria-pressed={allYears}
          onClick={() => setYears(data.summary.yearRange)}
        >
          All years
        </button>
        <button
          aria-pressed={
            range[0] === data.summary.yearRange[1] - 5 &&
            range[1] === data.summary.yearRange[1] - 1
          }
          onClick={() =>
            setYears([
              data.summary.yearRange[1] - 5,
              data.summary.yearRange[1] - 1,
            ])
          }
        >
          Last 5 full years
        </button>
      </div>
      <div className="plain-note">
        <CircleHelp size={20} />
        <div>
          <strong>A year is when the record was made.</strong>
          <p>
            For example, a notice dated 2018 was issued in 2018 and was still
            open in this saved dataset. It does not tell us how many buildings
            were empty in 2018.
          </p>
          <p>
            {data.summary.yearRange[1]} is an unfinished year in this snapshot.
          </p>
        </div>
      </div>
    </>
  );
  const panelContent =
    !data || !series ? (
      <div className="panel-loading" role="status">
        {error ? (
          <>
            <h2>The records couldn’t load.</h2>
            <p>Your map is still here. Try loading the numbers again.</p>
            <button
              className="primary-button"
              onClick={() => setDataRetry((value) => value + 1)}
            >
              Try again
            </button>
          </>
        ) : (
          <>
            <h2>Baltimore, block by block.</h2>
            <p>Loading the colors and numbers…</p>
            {LAYER_ORDER.map((key) => (
              <div className="skeleton-row" key={key}>
                <i style={{ background: LAYERS[key].hex }} />
                <span>{LAYERS[key].short}</span>
              </div>
            ))}
          </>
        )}
      </div>
    ) : panel === "layers" ? (
      layersPanel
    ) : panel === "places" ? (
      placesPanel
    ) : panel === "years" ? (
      yearsPanel
    ) : (
      <Trends
        data={data}
        series={series}
        range={range}
        scope={scope}
        metric={metric}
        onMetric={setMetric}
        onYear={(year) => {
          setYears([year, year]);
          setSheetOpen(false);
        }}
      />
    );
  const nav = (mobile: boolean) => (
    <nav
      className={mobile ? "mobile-tabs" : "panel-tabs"}
      aria-label={mobile ? "Explore the map" : "Explore tools"}
    >
      {PANELS.map(({ key, label, Icon }) => (
        <button
          key={key}
          className={panel === key && (!mobile || sheetOpen) ? "selected" : ""}
          aria-pressed={panel === key && (!mobile || sheetOpen)}
          aria-haspopup={mobile ? "dialog" : undefined}
          onClick={() => openPanel(key)}
        >
          <Icon size={20} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <main className={`map-app ${focused ? "is-focused" : ""}`}>
      <a
        href="#explore-panel"
        className="skip-link"
        onClick={() => {
          setFocused(false);
          if (window.matchMedia("(max-width: 899px)").matches)
            setSheetOpen(true);
        }}
      >
        Skip to map data and controls
      </a>
      <h1 className="sr-only">Explore Baltimore’s housing on a 3D map</h1>
      <p id="map-instructions" className="sr-only">
        Drag to move around, pinch or use the zoom buttons to get closer. You
        can also choose a neighborhood using Places. Every map number is
        available in the panels.
      </p>
      <div className="full-map">
        <CityMap
          data={data}
          focused={focused}
          active={active}
          range={range}
          mode={mode}
          selectedNeighborhood={neighborhood}
          compareNeighborhood={compare ? compareWith : null}
          permits={permits}
          selectedRecord={record}
          camera={camera}
          onSelectNeighborhood={selectNeighborhood}
          onSelectRecord={(value) => {
            setSheetOpen(false);
            if (value && data) {
              const points =
                value.layer === "permit" ? permits : data.points[value.layer];
              if (points) {
                const index = points.n[value.index];
                setNeighborhood(index >= 0 ? index : null);
                setCompare(false);
                setCompareWith(null);
              }
            }
            setRecord(value);
          }}
          onUnavailable={() => openPanel("places")}
        />
      </div>
      <header className="map-header">
        <a href="/" className="brand" aria-label="bmore.casa home">
          <span className="brand-mark">
            <ChartNoAxesCombined size={24} />
          </span>
          <span>
            bmore<span className="brand-suffix">.casa</span>
            <small>A closer look at Baltimore</small>
          </span>
        </a>
        <div className="header-search">
          {data ? (
            <SearchBox
              data={data}
              permits={permits}
              onSelect={onSearch}
              onRequestRecords={ensureRecords}
              recordsStatus={recordsStatus}
            />
          ) : (
            <div className="search-placeholder">
              Search will be ready in a moment…
            </div>
          )}
        </div>
        <div className="header-actions">
          <button
            className="header-button download-button"
            disabled={!data}
            onClick={exportCSV}
          >
            {downloaded ? <Check size={18} /> : <ArrowDownToLine size={18} />}
            <span>{downloaded ? "Downloaded" : "Download data"}</span>
          </button>
          <button
            className="header-button help-button"
            aria-label="How to explore this map"
            onClick={() => setHelp(true)}
          >
            <CircleHelp size={20} />
            <span>How to explore</span>
          </button>
          <button
            className="icon-button focus-button"
            aria-label={
              focused ? "Show map panels" : "Hide panels for a clear map"
            }
            aria-pressed={focused}
            onClick={() => setFocused(!focused)}
          >
            {focused ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        </div>
      </header>

      <aside
        id="explore-panel"
        className="desktop-panel"
        tabIndex={-1}
        aria-label="Map data and controls"
      >
        <div className="panel-brandline">
          <span title={scope}>
            <Compass size={17} /> <span>{scope}</span>
          </span>
          <button
            aria-label="Hide map panel"
            className="icon-button"
            onClick={() => setFocused(true)}
          >
            <X size={17} />
          </button>
        </div>
        {nav(false)}
        <div className="panel-scroll thin-scroll" ref={panelBody}>
          {panelContent}
        </div>
        <div className="panel-footer">
          <button onClick={() => setHelp(true)}>
            <CircleHelp size={16} />
            How to read the map
          </button>
          <button disabled={!data} onClick={reset}>
            <RotateCcw size={15} />
            Reset
          </button>
        </div>
      </aside>

      <div className="map-view-tools" aria-label="Map view">
        <button
          aria-pressed={mode === "columns"}
          className={mode === "columns" ? "selected" : ""}
          onClick={() => setMode("columns")}
        >
          <Boxes size={19} />
          <span>3D stacks</span>
        </button>
        <button
          aria-pressed={mode === "records"}
          className={mode === "records" ? "selected" : ""}
          onClick={() => setMode("records")}
        >
          <MapPin size={18} />
          <span>Record dots</span>
        </button>
        <button
          className="home-button"
          aria-label="Show all Baltimore"
          title="Show all Baltimore"
          onClick={() => {
            setCompare(false);
            selectNeighborhood(null);
          }}
        >
          <Focus size={20} />
        </button>
      </div>
      <div className="map-explainer">
        <span className="mini-stacks" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <div>
          <strong>
            {mode === "columns"
              ? "Taller stacks. More records."
              : "One dot. One city record."}
          </strong>
          <span>
            {mode === "columns"
              ? "Tap a place to see its story. These are counts, not building heights."
              : "Tap a dot to find out what the city recorded."}
          </span>
          <div className="quick-legend">
            {enabled.map((key) => (
              <span key={key}>
                <i style={{ background: LAYERS[key].hex }} />
                {LEGEND[key]}
              </span>
            ))}
          </div>
        </div>
        <button onClick={() => setHelp(true)} aria-label="Explain the map">
          <CircleHelp size={19} />
        </button>
      </div>
      {data && !enabled.length && (
        <div className="map-message" role="status">
          Your layers are off.{" "}
          <button onClick={() => openPanel("layers")}>
            Choose a color to get started
          </button>
        </div>
      )}
      {mode === "records" && recordsStatus !== "ready" && (
        <div className="map-message" role="status">
          {recordsStatus === "error" ? (
            <>
              Address records couldn’t load.{" "}
              <button onClick={ensureRecords}>Try again</button>
            </>
          ) : (
            "Loading individual records…"
          )}
        </div>
      )}
      {mode === "records" && recordsStatus === "ready" && active.permit && (
        <div className="permit-message" role="status">
          {neighborhood === null ? (
            <button onClick={() => openPanel("places")}>
              Choose a neighborhood to see its building permits.
            </button>
          ) : permitStatus === "loading" ? (
            "Loading building permits…"
          ) : permitStatus === "error" ? (
            <button onClick={() => setPermitRetry((value) => value + 1)}>
              Building permits couldn’t load. Try again.
            </button>
          ) : (
            "Building permits shown for the selected neighborhood."
          )}
        </div>
      )}

      <section className="map-timebar" aria-label="Quick year controls">
        <button
          className="play-button"
          disabled={!data}
          aria-label={playing ? "Pause years" : "Play through years"}
          onClick={play}
        >
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button className="timebar-years" onClick={() => openPanel("years")}>
          <strong>
            {range[0]}–{range[1]}
          </strong>
          <span>
            {allYears ? "All recorded years" : "Selected record years"}
            <ChevronDown size={13} />
          </span>
        </button>
        <label className="timebar-slider">
          <span className="sr-only">Last year shown on the map</span>
          <input
            disabled={!data}
            type="range"
            min={range[0]}
            max={data?.summary.yearRange[1] ?? 2026}
            value={range[1]}
            onChange={(event) =>
              setYears([range[0], Number(event.target.value)])
            }
          />
          <span>
            <span>{range[0]}</span>
            <span>{data?.summary.yearRange[1] ?? 2026}*</span>
          </span>
        </label>
        <button
          className="icon-button"
          disabled={!data}
          aria-label="Show all years"
          onClick={() => data && setYears(data.summary.yearRange)}
        >
          <RotateCcw size={17} />
        </button>
      </section>
      <div className="desktop-snapshot">
        <span>
          {data
            ? `Saved ${fmtDate(data.summary.generatedAt.slice(0, 10))}`
            : "Public city records"}
        </span>
        <button disabled={!data} onClick={() => setAbout(true)}>
          Sources & limits
        </button>
        <span>* {data?.summary.yearRange[1] ?? 2026} is a partial year</span>
      </div>

      <section className="mobile-dock" aria-label="Explore Baltimore">
        <div className="mobile-context">
          <div>
            <strong>{scope}</strong>
            <span>
              {range[0]}–{range[1]} ·{" "}
              {data
                ? `${fmt(counts.vacant)} empty-building notices`
                : "Loading city records…"}
            </span>
          </div>
          <button
            className="icon-button"
            aria-label="Explore this place"
            onClick={() =>
              openPanel(neighborhood === null ? "layers" : "places")
            }
          >
            <ChevronDown size={20} />
          </button>
        </div>
        {nav(true)}
        <button
          className="mobile-source"
          disabled={!data}
          onClick={() => setAbout(true)}
        >
          Saved city data ·{" "}
          {data ? fmtDate(data.summary.generatedAt.slice(0, 10)) : "Loading…"} ·
          Not live
        </button>
      </section>
      {focused && (
        <button className="restore-panels" onClick={() => setFocused(false)}>
          <Layers3 size={19} />
          Show controls
        </button>
      )}

      <OverlayDialog
        open={sheetOpen}
        title={PANELS.find((item) => item.key === panel)!.label}
        onClose={() => setSheetOpen(false)}
        sheet
      >
        {panelContent}
      </OverlayDialog>
      <OverlayDialog
        open={!!detail}
        title="This city record"
        onClose={() => setRecord(null)}
        sheet
      >
        {detail && (
          <RecordCard record={detail} onClose={() => setRecord(null)} />
        )}
      </OverlayDialog>
      <OverlayDialog
        open={help}
        title="A whole city. Made a little clearer."
        onClose={() => setHelp(false)}
      >
        <p className="guide-lead">
          You don’t need to know maps or statistics. Start with a color and
          follow your curiosity.
        </p>
        <div className="guide-step">
          <span className="guide-icon">
            <Layers3 size={24} />
          </span>
          <div>
            <h3>Pick what you want to see.</h3>
            <p>
              Each color is a kind of city record. Turn colors on and off in{" "}
              <strong>Layers</strong>. Their numbers appear beside their names.
            </p>
          </div>
        </div>
        <div className="guide-step">
          <span className="guide-icon">
            <Boxes size={24} />
          </span>
          <div>
            <h3>A taller stack means more records.</h3>
            <p>
              The stacks count records in small areas. They are{" "}
              <strong>not the height of real buildings</strong>. One building
              may appear in several colors.
            </p>
          </div>
        </div>
        <div className="guide-step">
          <span className="guide-icon">
            <MapPin size={24} />
          </span>
          <div>
            <h3>Get closer to a place.</h3>
            <p>
              Drag to move. Pinch or use + and − to zoom. Tap a neighborhood, or
              choose its name in <strong>Places</strong>. Switch to{" "}
              <strong>Record dots</strong> to read individual records.
            </p>
          </div>
        </div>
        <div className="guide-step">
          <span className="guide-icon">
            <CalendarDays size={24} />
          </span>
          <div>
            <h3>Try a different year.</h3>
            <p>
              <strong>Years</strong> changes which record dates you see.{" "}
              <strong>Charts</strong> shows the numbers as simple bars. A permit
              is permission for work, not proof it was done.
            </p>
          </div>
        </div>
        <div className="plain-note">
          <CircleHelp size={21} />
          <div>
            <strong>A snapshot, not a live view.</strong>
            <p>
              These records were saved{" "}
              {data
                ? fmtDate(data.summary.generatedAt.slice(0, 10))
                : "in September 2026"}
              . Buildings may have changed since. No neighborhood’s story can be
              told by one number.
            </p>
          </div>
        </div>
        <div className="guide-actions">
          <button className="primary-button" onClick={() => setHelp(false)}>
            Let’s explore <Compass size={18} />
          </button>
          <button
            className="text-button"
            disabled={!data}
            onClick={() => {
              setHelp(false);
              setAbout(true);
            }}
          >
            See sources & limitations
          </button>
          <button className="text-button" disabled={!data} onClick={exportCSV}>
            <ArrowDownToLine size={17} />
            {downloaded ? "Downloaded" : "Download the data"}
          </button>
        </div>
      </OverlayDialog>
      {about && data && (
        <AboutModal summary={data.summary} onClose={() => setAbout(false)} />
      )}
      <span className="sr-only" role="status">
        {downloaded ? "Neighborhood data downloaded as a CSV file." : ""}
      </span>
    </main>
  );
}
