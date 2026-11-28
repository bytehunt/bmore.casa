import { LAYER_ORDER, type LayerKey } from "@/lib/geo/constants";
import { layerSeries, sumRange, type YearRange } from "./stats";
import type { CityData } from "./types";

/** Keep the four measures separate: rehab permits overlap building permits. */
export function neighborhoodCounts(data: CityData, range: YearRange) {
  return data.neighborhoods.features.map(({ properties }) => {
    const series = layerSeries(data.aggregates, data.summary, properties.i);
    const counts = Object.fromEntries(
      LAYER_ORDER.map((key) => [key, sumRange(series, key, range)]),
    ) as Record<LayerKey, number>;
    return { ...properties, counts };
  });
}

export function neighborhoodCSV(data: CityData, range: YearRange) {
  const escape = (value: string | number | null) =>
    `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = neighborhoodCounts(data, range).map((row) => [
    row.name,
    range[0],
    range[1],
    row.parcels,
    ...LAYER_ORDER.map((key) => row.counts[key]),
    data.summary.generatedAt,
  ]);
  return [
    [
      "Neighborhood",
      "From year",
      "To year",
      "Parcels",
      "Open notices by issue year",
      "Rehab permit records",
      "Completed city demolitions",
      "Building permit records",
      "Snapshot generated",
    ],
    ...rows,
  ]
    .map((row) => row.map(escape).join(","))
    .join("\r\n");
}
