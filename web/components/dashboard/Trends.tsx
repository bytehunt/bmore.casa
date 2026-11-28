"use client";

import { useState } from "react";
import { LAYER_ORDER, LAYERS, type LayerKey } from "@/lib/geo/constants";
import { fmt, type LayerSeries, type YearRange } from "@/lib/data/stats";
import type { CityData } from "@/lib/data/types";

export default function Trends({
  data,
  series,
  range,
  scope,
  metric,
  onMetric,
  onYear,
}: {
  data: CityData;
  series: LayerSeries;
  range: YearRange;
  scope: string;
  metric: LayerKey;
  onMetric: (key: LayerKey) => void;
  onYear: (year: number) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const values = series.byLayer[metric];
  const max = Math.max(1, ...values);
  const ceiling = Math.ceil(max / 4) * 4;
  const start = Number(data.summary.datasets[metric].dateRange[0].slice(0, 4));
  const end = Number(data.summary.datasets[metric].dateRange[1].slice(0, 4));
  const peak = values.indexOf(Math.max(...values));
  const hasRecords = values.some((value) => value > 0);
  return (
    <section className="surface trends-panel" aria-label="Annual records chart">
      <div className="trends-top">
        <div>
          <div className="eyebrow">THE LONG VIEW · {scope}</div>
          <h2>Find the rhythm in the records</h2>
        </div>
        <div className="chart-tabs">
          {LAYER_ORDER.map((key) => (
            <button
              key={key}
              onClick={() => {
                onMetric(key);
                setHover(null);
              }}
              aria-pressed={metric === key}
              className={metric === key ? "selected" : ""}
            >
              <i style={{ background: LAYERS[key].hex }} />
              {LAYERS[key].short}
            </button>
          ))}
        </div>
      </div>
      <div className="chart-layout">
        <div className="annual-chart">
          <div className="chart-axis">
            {[1, 0.75, 0.5, 0.25, 0].map((part) => (
              <span key={part}>{fmt(ceiling * part)}</span>
            ))}
          </div>
          <div className="chart-plot">
            <div className="chart-grid">
              {[0, 1, 2, 3, 4].map((i) => (
                <i key={i} />
              ))}
            </div>
            <div className="chart-bars">
              {series.years.map((year, index) => {
                const covered = year >= start && year <= end;
                const selected = year >= range[0] && year <= range[1];
                return (
                  <button
                    key={year}
                    className={`annual-bar ${selected ? "in-range" : "outside-range"}`}
                    onClick={() => onYear(year)}
                    onMouseEnter={() => setHover(index)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(index)}
                    onBlur={() => setHover(null)}
                    aria-label={`${year}: ${covered ? fmt(values[index]) + " " + LAYERS[metric].short : "outside source coverage"}. Filter to this year.`}
                    style={
                      { "--layer": LAYERS[metric].hex } as React.CSSProperties
                    }
                  >
                    <span
                      className="bar-body"
                      style={{
                        height: `${covered ? Math.max(values[index] > 0 ? 1 : 0, (values[index] / ceiling) * 100) : 0}%`,
                      }}
                    />
                    {hover === index && (
                      <span className="bar-tooltip">
                        {year}
                        <strong>
                          {covered ? fmt(values[index]) : "Not covered"}
                        </strong>
                      </span>
                    )}
                    <span className="bar-year">
                      {index % 2 === 0 || index === series.years.length - 1
                        ? String(year).slice(2)
                        : ""}
                    </span>
                    {!covered && <span className="no-coverage" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="chart-callout">
          <span className="eyebrow">
            {hover !== null
              ? "YEAR IN FOCUS"
              : hasRecords
                ? "PEAK RECORD YEAR"
                : "NO RECORDED ACTIVITY"}
          </span>
          <strong>
            {hover !== null || hasRecords ? series.years[hover ?? peak] : "—"}
          </strong>
          <span className="callout-value" style={{ color: LAYERS[metric].hex }}>
            {hover !== null &&
            (series.years[hover] < start || series.years[hover] > end)
              ? "Outside coverage"
              : `${fmt(values[hover ?? peak])} ${LAYERS[metric].short.toLowerCase()}`}
          </span>
          <p>
            {metric === "vacant"
              ? "Issue years of notices still open in this snapshot. This is not a history of vacant buildings."
              : `Source coverage: ${start}–${end}. ${end === data.summary.yearRange[1] ? `${end} is incomplete.` : ""}`}
          </p>
        </div>
      </div>
      <div className="chart-bottom">
        <span>
          Records by {LAYERS[metric].dateLabel.toLowerCase()} year ·{" "}
          {series.years[0]}–{series.years.at(-1)}
        </span>
        <span>Hover for details. Click a bar to filter the atlas.</span>
      </div>
    </section>
  );
}
