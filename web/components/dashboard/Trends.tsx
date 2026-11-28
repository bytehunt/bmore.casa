"use client";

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
  const values = series.byLayer[metric];
  const max = Math.max(1, ...values);
  const start = Number(data.summary.datasets[metric].dateRange[0].slice(0, 4));
  const end = Number(data.summary.datasets[metric].dateRange[1].slice(0, 4));
  const peak = values.indexOf(Math.max(...values));
  return (
    <section className="trends-panel" aria-label="Records by year">
      <div className="panel-intro">
        <span className="eyebrow">THE NUMBERS, MADE VISIBLE</span>
        <h2>Which years stand out?</h2>
        <p>
          A longer bar means more records. Tap a year to show it on the map.
        </p>
      </div>
      <label className="field-label">
        Choose a record type
        <select
          value={metric}
          onChange={(event) => onMetric(event.target.value as LayerKey)}
        >
          {LAYER_ORDER.map((key) => (
            <option key={key} value={key}>
              {LAYERS[key].short}
            </option>
          ))}
        </select>
      </label>
      <div className="chart-summary">
        <span>{scope}</span>
        {values.some((value) => value > 0) ? (
          <p>
            <strong>{series.years[peak]}</strong> has the most records:{" "}
            <strong style={{ color: LAYERS[metric].hex }}>
              {fmt(values[peak])}
            </strong>
            .
          </p>
        ) : (
          <p>No records of this type were found for this place.</p>
        )}
      </div>
      <div
        className="year-bar-list"
        aria-label={`${LAYERS[metric].short} each year in ${scope}`}
      >
        {series.years
          .filter((year) => year >= start && year <= end)
          .map((year) => {
            const value = values[series.years.indexOf(year)],
              selected = year >= range[0] && year <= range[1];
            return (
              <button
                key={year}
                className={`year-bar-row ${selected ? "in-range" : "outside-range"}`}
                onClick={() => onYear(year)}
                aria-label={`Show ${year}: ${fmt(value)} ${LAYERS[metric].short}${year === end && end === data.summary.yearRange[1] ? ", partial year" : ""}`}
                aria-pressed={selected}
              >
                <span>
                  {year}
                  {year === end && end === data.summary.yearRange[1] ? "*" : ""}
                </span>
                <span className="year-bar-track">
                  <i
                    style={{
                      background: LAYERS[metric].hex,
                      transform: `scaleX(${value / max})`,
                    }}
                  />
                </span>
                <strong>{fmt(value)}</strong>
              </button>
            );
          })}
      </div>
      <p className="small-note">
        * {data.summary.yearRange[1]} is an unfinished year in this snapshot.
        This source covers {start}–{end}; earlier years are not counted as zero.
      </p>
      <div className="plain-note">
        <p>
          {metric === "vacant"
            ? "These are the issue years of notices still open when the data was saved. They do not show how many buildings were empty in each past year."
            : "Years follow the dates on the city’s records. The sources cover different periods, so compare them carefully."}
        </p>
      </div>
    </section>
  );
}
