import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { neighborhoodCounts, neighborhoodCSV } from "./explore";
import { toPointSet } from "./load";
import { describeRecord, layerSeries, sumRange } from "./stats";
import { LAYER_ORDER, TYPE_TO_LAYER } from "../geo/constants";
import type { CityData, RawPoints } from "./types";

const directory = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../public/data",
);
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(join(directory, name), "utf8"));
const raw = {
  vacant: read<RawPoints>("vacant.json"),
  rehab: read<RawPoints>("rehabs.json"),
  demolition: read<RawPoints>("demolitions.json"),
};
const data: CityData = {
  summary: read("summary.json"),
  aggregates: read("aggregates.json"),
  neighborhoods: read("neighborhoods.geojson"),
  hex: read("hex.json"),
  points: {
    vacant: toPointSet("vacant", raw.vacant),
    rehab: toPointSet("rehab", raw.rehab),
    demolition: toPointSet("demolition", raw.demolition),
  },
};

describe("Shipped Baltimore snapshot", () => {
  it("matches every citywide annual chart to actual source records", () => {
    const series = layerSeries(data.aggregates, data.summary, null);
    for (const key of ["vacant", "rehab", "demolition"] as const) {
      assert.equal(data.points[key].length, data.summary.datasets[key].records);
      for (const [i, year] of series.years.entries()) {
        const actual = raw[key].date.filter(
          (date) => date && Number(date.slice(0, 4)) === year,
        ).length;
        assert.equal(series.byLayer[key][i], actual, `${key} ${year}`);
      }
    }
  });

  it("matches neighborhood counts and filtered exports to record-level dates and locations", () => {
    for (const range of [
      [2004, 2026],
      [2021, 2025],
      [2026, 2026],
    ] as [number, number][]) {
      const rows = neighborhoodCounts(data, range);
      assert.equal(rows.length, 279);
      for (const key of ["vacant", "rehab", "demolition"] as const) {
        const expected = new Map<number, number>();
        const points = data.points[key];
        for (let i = 0; i < points.length; i++) {
          if (points.year[i] >= range[0] && points.year[i] <= range[1])
            expected.set(points.n[i], (expected.get(points.n[i]) ?? 0) + 1);
        }
        for (const row of rows)
          assert.equal(
            row.counts[key],
            expected.get(row.i) ?? 0,
            `${row.name} / ${key} / ${range}`,
          );
      }
      const csv = neighborhoodCSV(data, range).split("\r\n");
      assert.equal(csv.length, 280);
      assert.equal(csv[0].split(",").length, 9);
      assert.ok(csv[1].includes(`"${range[0]}","${range[1]}"`));
      assert.ok(csv[1].endsWith(`"${data.summary.generatedAt}"`));
    }
  });

  it("has valid map references and count-conserving hex bins", () => {
    data.neighborhoods.features.forEach((feature, index) => {
      assert.equal(feature.id, index);
      assert.equal(feature.properties.i, index);
    });
    const totals = { vacant: 0, rehab: 0, demolition: 0, permit: 0 };
    for (const [cell, type, year, count] of data.hex.rows) {
      assert.ok(data.hex.cells[cell]);
      assert.ok(TYPE_TO_LAYER[type]);
      assert.ok(
        year >= data.summary.yearRange[0] && year <= data.summary.yearRange[1],
      );
      assert.ok(count > 0 && Number.isInteger(count));
      totals[TYPE_TO_LAYER[type]] += count;
    }
    // Geo-valid records may be fewer than source records, never more.
    for (const key of LAYER_ORDER)
      assert.ok(
        totals[key] > 0 && totals[key] <= data.summary.datasets[key].records,
      );
  });

  it("ships every nonempty permit neighborhood and matches the permit aggregate", () => {
    let count = 0;
    for (const feature of data.neighborhoods.features) {
      const index = feature.properties.i;
      const expected = sumRange(
        layerSeries(data.aggregates, data.summary, index),
        "permit",
        data.summary.yearRange,
      );
      if (!expected) continue;
      const points = read<RawPoints>(`permits/${index}.json`);
      assert.equal(points.lon.length, expected, feature.properties.name);
      count += points.lon.length;
    }
    assert.ok(count <= data.summary.datasets.permit.records);
    for (const name of readdirSync(join(directory, "permits")))
      assert.ok(/^\d+\.json$/.test(name));
  });

  it("record details retain dates, provenance, and source caveats", () => {
    for (const key of ["vacant", "rehab", "demolition"] as const) {
      const record = describeRecord(
        { layer: key, index: 0 },
        data.points[key],
        data.summary,
        data.neighborhoods.features.map((f) => f.properties),
      );
      assert.equal(record.title, raw[key].address[0]);
      assert.equal(record.sourceUrl, data.summary.datasets[key].url);
      assert.ok(record.fields.length > 0);
      assert.ok(record.notes.length > 0);
    }
  });
});
