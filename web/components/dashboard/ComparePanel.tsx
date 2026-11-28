"use client";

import { useMemo } from "react";
import { LAYER_ORDER, LAYERS } from "@/lib/geo/constants";
import { fmt, layerSeries, sumRange, type YearRange } from "@/lib/data/stats";
import type { CityData } from "@/lib/data/types";

interface Props {
  data: CityData;
  a: number;
  b: number | null;
  range: YearRange;
  onB: (index: number | null) => void;
}
export default function ComparePanel({ data, a, b, range, onB }: Props) {
  const first = useMemo(
    () => layerSeries(data.aggregates, data.summary, a),
    [data, a],
  );
  const second = useMemo(
    () => (b === null ? null : layerSeries(data.aggregates, data.summary, b)),
    [data, b],
  );
  const features = data.neighborhoods.features;
  return (
    <div className="comparison">
      <label className="comparison-label">
        Compare with
        <select
          aria-label="Comparison neighborhood"
          value={b ?? ""}
          onChange={(event) =>
            onB(event.target.value === "" ? null : Number(event.target.value))
          }
        >
          <option value="">Choose another neighborhood</option>
          {features
            .filter((f) => f.properties.i !== a)
            .map(({ properties: p }) => (
              <option key={p.i} value={p.i}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      <div className="comparison-legend">
        <span>
          <i />
          {features[a].properties.name}
        </span>
        {b !== null && (
          <span>
            <i />
            {features[b].properties.name}
          </span>
        )}
      </div>
      {LAYER_ORDER.map((key) => {
        const va = sumRange(first, key, range),
          vb = second ? sumRange(second, key, range) : 0,
          max = Math.max(1, va, vb);
        return (
          <div className="comparison-metric" key={key}>
            <span>{LAYERS[key].short}</span>
            <div>
              <i style={{ transform: `scaleX(${va / max})` }} />
              <strong>{fmt(va)}</strong>
            </div>
            <div>
              <i style={{ transform: `scaleX(${vb / max})` }} />
              <strong>{second ? fmt(vb) : "—"}</strong>
            </div>
          </div>
        );
      })}
      <p className="ranking-note">
        Record counts, {range[0]}–{range[1]}. Each pair shares a scale. Bigger
        neighborhoods may have more records because they have more properties.
      </p>
    </div>
  );
}
