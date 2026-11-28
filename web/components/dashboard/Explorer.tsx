"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  Building2,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  CircleHelp,
  Focus,
  Globe2,
  Layers3,
  MapPin,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  X,
} from "lucide-react";
import AboutModal from "./AboutModal";
import SearchBox, { type SearchHit } from "./SearchBox";
import RecordCard from "./RecordCard";
import ComparePanel from "./ComparePanel";
import Trends from "./Trends";
import type { CameraCommand, ViewMode } from "@/components/map/CityMap";
import { loadCityData, loadPermits } from "@/lib/data/load";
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
  loading: () => <div className="map-loading">Preparing the map…</div>,
});
const titles: Record<LayerKey, string> = {
  vacant: "Open vacant notices",
  rehab: "Rehabilitation permits",
  demolition: "City demolitions",
  permit: "Building permits",
};
const descriptions: Record<LayerKey, string> = {
  vacant: "Open in the source snapshot",
  rehab: "On previously vacant buildings",
  demolition: "Recorded as completed",
  permit: "Issued permits, not buildings",
};

export default function Explorer() {
  const [data, setData] = useState<CityData | null>(null);
  const [error, setError] = useState(false);
  const [active, setActive] = useState<Record<LayerKey, boolean>>({
    vacant: true,
    rehab: true,
    demolition: true,
    permit: false,
  });
  const [range, setRange] = useState<YearRange>([2004, 2026]);
  const [mode, setMode] = useState<ViewMode>("columns");
  const [neighborhood, setNeighborhood] = useState<number | null>(null);
  const [compare, setCompare] = useState(false);
  const [compareWith, setCompareWith] = useState<number | null>(null);
  const [record, setRecord] = useState<RecordRef | null>(null);
  const [permits, setPermits] = useState<PointSet | null>(null);
  const [permitError, setPermitError] = useState(false);
  const [permitRetry, setPermitRetry] = useState(0);
  const [permitsLoading, setPermitsLoading] = useState(false);
  const [camera, setCamera] = useState<CameraCommand>({
    kind: "city",
    nonce: 0,
  });
  const [about, setAbout] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [metric, setMetric] = useState<LayerKey>("vacant");
  const [rankingMetric, setRankingMetric] = useState<LayerKey>("vacant");
  const [rate, setRate] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const nonce = useRef(0);
  const cache = useRef(new Map<number, PointSet>());
  const mapPanel = useRef<HTMLElement>(null);
  const insightPanel = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadCityData()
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
  }, []);

  useEffect(() => {
    setPermits(null);
    setPermitError(false);
    setPermitsLoading(false);
    if (neighborhood === null || !active.permit) return;
    const cached = cache.current.get(neighborhood);
    if (cached) {
      setPermits(cached);
      return;
    }
    let cancelled = false;
    setPermitsLoading(true);
    loadPermits(neighborhood)
      .then((value) => {
        cache.current.set(neighborhood, value);
        if (!cancelled) {
          setPermits(value);
          setPermitsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPermitError(true);
          setPermitsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [neighborhood, active.permit, permitRetry]);

  useEffect(() => {
    if (!playing || !data) return;
    if (range[1] >= data.summary.yearRange[1]) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setRange(([a, b]) => [a, b + 1]), 850);
    return () => clearTimeout(timer);
  }, [playing, range, data]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !about) {
        setRecord(null);
        setExpanded(false);
        setPlaying(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [about]);

  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [expanded]);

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
      setCompareWith((value) => (value === index ? null : value));
      setRecord(null);
      setMode(index === null ? "columns" : "records");
      fly(index);
    },
    [fly],
  );

  // Keep both selected neighborhoods visible when comparing distant areas.
  useEffect(() => {
    if (!compare || !data || neighborhood === null || compareWith === null)
      return;
    const a = data.neighborhoods.features[neighborhood].properties.bbox;
    const b = data.neighborhoods.features[compareWith].properties.bbox;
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
  }, [compare, data, neighborhood, compareWith]);
  const onSearch = (hit: SearchHit) => {
    if (!data) return;
    if (hit.kind === "neighborhood") {
      selectNeighborhood(hit.index);
      return;
    }
    const set = hit.layer === "permit" ? permits : data.points[hit.layer];
    if (!set) return;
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
    [data, neighborhood],
  );
  const rows = useMemo(
    () => (data ? neighborhoodCounts(data, range) : []),
    [data, range],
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
  const openCompare = () => {
    setCompare(true);
    if (neighborhood === null && ranked[0]) selectNeighborhood(ranked[0].i);
    insightPanel.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "nearest",
    });
  };

  if (!data || !series)
    return (
      <main className="loading-screen">
        <div className="brand-mark">
          <ChartNoAxesCombined size={27} />
        </div>
        <h1>
          bmore<span>.casa</span>
        </h1>
        <p role="status">
          {error
            ? "We couldn’t load Baltimore’s records."
            : "A whole city. A closer look."}
        </p>
        {error ? (
          <button
            className="button primary"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        ) : (
          <div className="loading-track">
            <i />
          </div>
        )}
      </main>
    );
  const scope =
    neighborhood === null
      ? "All Baltimore"
      : data.neighborhoods.features[neighborhood].properties.name;
  const allYears =
    range[0] === data.summary.yearRange[0] &&
    range[1] === data.summary.yearRange[1];
  const counts = Object.fromEntries(
    LAYER_ORDER.map((key) => [key, sumRange(series, key, range)]),
  ) as Record<LayerKey, number>;

  return (
    <div className="atlas">
      <a href="#explorer" className="skip-link">
        Skip to explorer
      </a>
      <header className="site-header">
        <a href="/" className="brand" aria-label="bmore.casa home">
          <span className="brand-mark">
            <ChartNoAxesCombined size={23} />
          </span>
          bmore<span className="brand-suffix">.casa</span>
          <span className="brand-label">THE BALTIMORE ATLAS</span>
        </a>
        <nav aria-label="Main navigation">
          <button
            className={!compare ? "nav-link selected" : "nav-link"}
            onClick={() => {
              setCompare(false);
              mapPanel.current?.scrollIntoView({
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                  .matches
                  ? "instant"
                  : "smooth",
                block: "nearest",
              });
            }}
          >
            Explore the city
          </button>
          <button
            className={compare ? "nav-link selected" : "nav-link"}
            onClick={openCompare}
          >
            Compare neighborhoods
          </button>
          <button className="nav-link" onClick={() => setAbout(true)}>
            Behind the data
          </button>
        </nav>
        <button className="button export-button" onClick={exportCSV}>
          {downloaded ? <Check size={16} /> : <ArrowDownToLine size={16} />}
          <span>{downloaded ? "Downloaded" : "Export data"}</span>
        </button>
      </header>

      <main id="explorer" className="page-content">
        <section className="page-intro">
          <div>
            <div className="eyebrow">
              <span className="accent-dash" /> A CLOSER LOOK AT CHARM CITY
            </div>
            <h1>
              Every block tells a story<span>.</span>
            </h1>
            <p>
              Discover the patterns shaping Baltimore’s housing, one
              neighborhood at a time.
            </p>
          </div>
          <button className="snapshot" onClick={() => setAbout(true)}>
            <span>
              <Globe2 size={14} /> PUBLIC DATA SNAPSHOT
            </span>
            <strong>{fmtDate(data.summary.generatedAt.slice(0, 10))}</strong>
            <small>
              {data.summary.neighborhoods.count} neighborhoods · 4 datasets
            </small>
          </button>
        </section>

        <div className="scope-heading">
          <span>
            <MapPin size={14} />
            {scope}
            <span className="scope-divider">/</span>
            {allYears ? "All recorded years" : `${range[0]}–${range[1]}`}
          </span>
          <span>Click a card to toggle its map layer</span>
        </div>
        <section
          className="metric-grid"
          aria-label="Map layers and record counts"
        >
          {LAYER_ORDER.map((key) => {
            const max = Math.max(1, ...series.byLayer[key]);
            return (
              <button
                key={key}
                className={`metric-card ${active[key] ? "is-active" : "is-muted"}`}
                aria-pressed={active[key]}
                onClick={() => {
                  setActive((value) => ({ ...value, [key]: !value[key] }));
                  setRecord(null);
                }}
                style={{ "--layer": LAYERS[key].hex } as React.CSSProperties}
              >
                <div className="metric-top">
                  <span>{titles[key]}</span>
                  <span className="layer-check">
                    {active[key] ? <Check size={12} /> : <span />}
                  </span>
                </div>
                <div className="metric-value">
                  <strong>{fmt(counts[key])}</strong>
                  <svg viewBox="0 0 95 32" aria-hidden="true">
                    {series.byLayer[key].map((v, i) => (
                      <rect
                        key={i}
                        x={i * 4.1}
                        y={32 - (v / max) * 30}
                        width="2.5"
                        height={(v / max) * 30}
                        rx="1"
                        fill={LAYERS[key].hex}
                        opacity={
                          series.years[i] >= range[0] &&
                          series.years[i] <= range[1]
                            ? 0.85
                            : 0.16
                        }
                      />
                    ))}
                  </svg>
                </div>
                <div className="metric-description">{descriptions[key]}</div>
              </button>
            );
          })}
        </section>

        <div className="workspace-grid">
          <div className="visual-column">
            <section
              className={`map-panel surface ${expanded ? "is-expanded" : ""}`}
              ref={mapPanel}
              aria-label="City map"
            >
              <div className="map-toolbar">
                <div className="map-title">
                  <span className="eyebrow">THE BIG PICTURE</span>
                  <h2>Baltimore, block by block</h2>
                </div>
                <div className="map-view-control" aria-label="Map view">
                  <button
                    aria-pressed={mode === "columns"}
                    className={mode === "columns" ? "selected" : ""}
                    onClick={() => setMode("columns")}
                  >
                    <Layers3 size={14} />
                    3D density
                  </button>
                  <button
                    aria-pressed={mode === "records"}
                    className={mode === "records" ? "selected" : ""}
                    onClick={() => setMode("records")}
                  >
                    <ScanLine size={14} />
                    Records
                  </button>
                </div>
              </div>
              <div className="map-stage">
                <CityMap
                  data={data}
                  active={active}
                  range={range}
                  mode={mode}
                  selectedNeighborhood={neighborhood}
                  compareNeighborhood={compare ? compareWith : null}
                  permits={permits}
                  selectedRecord={record}
                  camera={camera}
                  onSelectNeighborhood={selectNeighborhood}
                  onSelectRecord={setRecord}
                />
                <div className="map-search">
                  <SearchBox
                    data={data}
                    permits={permits}
                    onSelect={onSearch}
                  />
                </div>
                <div className="map-tools">
                  <button
                    className="icon-button"
                    aria-label="Reset city view"
                    title="Reset city view"
                    onClick={() => selectNeighborhood(null)}
                  >
                    <Focus size={18} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={expanded ? "Exit expanded map" : "Expand map"}
                    title={expanded ? "Exit expanded map" : "Expand map"}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? (
                      <Minimize2 size={18} />
                    ) : (
                      <Maximize2 size={18} />
                    )}
                  </button>
                </div>
                <div className="map-caption">
                  <span className="map-coordinate">
                    39.2904° N &nbsp; 76.6122° W
                  </span>
                  <span>
                    {mode === "columns"
                      ? "Height = layer records; datasets may overlap"
                      : "Select a point to read its public record"}
                  </span>
                </div>
                {detail && (
                  <div className="record-overlay">
                    <RecordCard
                      record={detail}
                      onClose={() => setRecord(null)}
                    />
                  </div>
                )}
                {!LAYER_ORDER.some((key) => active[key]) && (
                  <div className="map-notice">
                    Select a layer above to see its records on the map.
                  </div>
                )}
                {mode === "records" && active.permit && (
                  <div className="permit-status" role="status">
                    {neighborhood === null ? (
                      "Choose a neighborhood to load individual permits."
                    ) : permitsLoading ? (
                      "Loading neighborhood permits…"
                    ) : permitError ? (
                      <>
                        <span>Permits couldn’t load.</span>{" "}
                        <button onClick={() => setPermitRetry((n) => n + 1)}>
                          Retry
                        </button>
                      </>
                    ) : (
                      `${fmt(permits?.length ?? 0)} permit records loaded · year filter applied on map`
                    )}
                  </div>
                )}
              </div>
              <div className="map-footer">
                <div className="map-legend">
                  {LAYER_ORDER.filter((key) => active[key]).map((key) => (
                    <span key={key}>
                      <i style={{ background: LAYERS[key].hex }} />
                      {LAYERS[key].short}
                    </span>
                  ))}
                </div>
                <span>Drag to explore · Right-drag to tilt</span>
              </div>
            </section>

            <section
              className="surface timeline-panel"
              aria-label="Timeline filter"
            >
              <div className="timeline-heading">
                <div>
                  <span className="eyebrow">CHANGE YOUR PERSPECTIVE</span>
                  <h2>A city through time</h2>
                </div>
                <div className="time-presets">
                  <button
                    className={allYears ? "selected" : ""}
                    onClick={() => setYears(data.summary.yearRange)}
                  >
                    All years
                  </button>
                  <button
                    className={
                      range[0] === data.summary.yearRange[1] - 5 &&
                      range[1] === data.summary.yearRange[1] - 1
                        ? "selected"
                        : ""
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
              </div>
              <div className="time-controls">
                <button
                  className="play-button"
                  aria-label={playing ? "Pause timeline" : "Play timeline"}
                  onClick={() => {
                    if (!playing && range[1] >= data.summary.yearRange[1])
                      setRange([
                        data.summary.yearRange[0],
                        data.summary.yearRange[0],
                      ]);
                    setPlaying(!playing);
                  }}
                >
                  {playing ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <div className="year-inputs">
                  <label>
                    From
                    <select
                      aria-label="From year"
                      value={range[0]}
                      onChange={(e) =>
                        setYears([
                          Number(e.target.value),
                          Math.max(Number(e.target.value), range[1]),
                        ])
                      }
                    >
                      {series.years.map((year) => (
                        <option key={year}>{year}</option>
                      ))}
                    </select>
                  </label>
                  <span>—</span>
                  <label>
                    To
                    <select
                      aria-label="To year"
                      value={range[1]}
                      onChange={(e) =>
                        setYears([
                          Math.min(Number(e.target.value), range[0]),
                          Number(e.target.value),
                        ])
                      }
                    >
                      {series.years.map((year) => (
                        <option key={year}>{year}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="timeline-slider">
                  <span className="sr-only">Timeline end year</span>
                  <input
                    type="range"
                    min={range[0]}
                    max={data.summary.yearRange[1]}
                    value={range[1]}
                    onChange={(e) =>
                      setYears([range[0], Number(e.target.value)])
                    }
                  />
                  <span>
                    <span>{range[0]}</span>
                    <span>{data.summary.yearRange[1]}</span>
                  </span>
                </label>
                <button
                  className="icon-button"
                  aria-label="Reset year range"
                  onClick={() => setYears(data.summary.yearRange)}
                >
                  <RotateCcw size={16} />
                </button>
              </div>
              <p className="chart-note">
                Years follow each source’s record date. Open notices are a
                snapshot, not historical vacancy. {data.summary.yearRange[1]} is
                a partial year.
              </p>
            </section>
          </div>

          <aside
            className="insight-column"
            ref={insightPanel}
            aria-label="Neighborhood insights"
          >
            <section className="surface neighborhood-panel">
              <div className="panel-heading">
                <div className="eyebrow">ZOOM INTO THE DETAILS</div>
                <h2>
                  {compare ? "Two places. One view." : "Neighborhood spotlight"}
                </h2>
                <p>Small areas. Different stories.</p>
              </div>
              <div className="select-wrap">
                <MapPin size={16} />
                <select
                  aria-label="Select neighborhood"
                  value={neighborhood ?? ""}
                  onChange={(e) =>
                    selectNeighborhood(
                      e.target.value === "" ? null : Number(e.target.value),
                    )
                  }
                >
                  <option value="">All Baltimore neighborhoods</option>
                  {data.neighborhoods.features.map(({ properties: p }) => (
                    <option key={p.i} value={p.i}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>
              {neighborhood !== null && (
                <div className="neighborhood-facts">
                  <span>
                    <strong>
                      {fmt(
                        data.neighborhoods.features[neighborhood].properties
                          .parcels,
                      )}
                    </strong>{" "}
                    parcels
                  </span>
                  <button onClick={() => selectNeighborhood(null)}>
                    <X size={12} /> Clear
                  </button>
                </div>
              )}
              <div className="insight-tabs">
                <button
                  className={!compare ? "selected" : ""}
                  onClick={() => setCompare(false)}
                >
                  Rankings
                </button>
                <button
                  className={compare ? "selected" : ""}
                  onClick={openCompare}
                >
                  Compare
                </button>
              </div>
              {compare && neighborhood !== null ? (
                <ComparePanel
                  data={data}
                  a={neighborhood}
                  b={compareWith}
                  range={range}
                  onA={selectNeighborhood}
                  onB={setCompareWith}
                  onClose={() => setCompare(false)}
                />
              ) : (
                <>
                  <div className="ranking-controls">
                    <select
                      aria-label="Ranking metric"
                      value={rankingMetric}
                      onChange={(e) =>
                        setRankingMetric(e.target.value as LayerKey)
                      }
                    >
                      {LAYER_ORDER.map((key) => (
                        <option key={key} value={key}>
                          {titles[key]}
                        </option>
                      ))}
                    </select>
                    <button
                      className={rate ? "rate-toggle selected" : "rate-toggle"}
                      onClick={() => setRate(!rate)}
                      aria-pressed={rate}
                    >
                      Per 1k parcels
                    </button>
                  </div>
                  <div className="ranking-list">
                    {ranked.slice(0, 6).map((row, index) => (
                      <button
                        key={row.i}
                        title={row.name}
                        className={`ranking-row ${neighborhood === row.i ? "selected" : ""}`}
                        onClick={() => selectNeighborhood(row.i)}
                      >
                        <span className="rank-number">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="rank-body">
                          <span>
                            <span>{row.name}</span>
                            <strong>{fmt(row.value, rate ? 1 : 0)}</strong>
                          </span>
                          <span className="rank-track">
                            <i
                              style={{
                                width: `${ranked[0]?.value ? (row.value / ranked[0].value) * 100 : 0}%`,
                                background: LAYERS[rankingMetric].hex,
                              }}
                            />
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="ranking-note">
                    {rate
                      ? "Records per 1,000 parcels. Areas with fewer than 100 parcels are excluded."
                      : "Ranked by record count in the selected years. Click a neighborhood to explore."}
                  </p>
                </>
              )}
            </section>
            <section className="field-note">
              <div className="eyebrow">
                <Activity size={13} /> A PATTERN WORTH EXPLORING
              </div>
              <strong>
                {Math.round(
                  Number(
                    data.summary.findings.find((f) => f.id === "concentration")
                      ?.values.top10_share ?? 0,
                  ) * 100,
                )}
                <span>%</span>
              </strong>
              <h3>of open notices. Just 10 neighborhoods.</h3>
              <p>
                Housing challenges are concentrated. Explore the map to see
                where the records cluster.
              </p>
              <button
                onClick={() => {
                  setRankingMetric("vacant");
                  setRate(false);
                  setCompare(false);
                  setYears(data.summary.yearRange);
                  selectNeighborhood(null);
                  setActive({
                    vacant: true,
                    rehab: false,
                    demolition: false,
                    permit: false,
                  });
                }}
              >
                Explore the pattern <Focus size={15} />
              </button>
              <small>Citywide · full September 2026 snapshot</small>
            </section>
          </aside>
        </div>

        <Trends
          data={data}
          series={series}
          range={range}
          scope={scope}
          metric={metric}
          onMetric={setMetric}
          onYear={(year) => setYears([year, year])}
        />
        <footer className="site-footer">
          <span>
            <Building2 size={14} /> Built around Baltimore. Grounded in public
            records.
          </span>
          <button onClick={() => setAbout(true)}>
            <CircleHelp size={14} /> Sources, methods & limitations
          </button>
          <span>
            bmore.casa <span className="footer-star">✳</span>
          </span>
        </footer>
      </main>
      {about && (
        <AboutModal summary={data.summary} onClose={() => setAbout(false)} />
      )}
    </div>
  );
}
