import { it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadCityOverview, loadPermits, loadRecordPoints } from "./load";
import { neighborhoodCounts } from "./explore";
import { layerSeries, sumRange } from "./stats";
import { LAYER_ORDER } from "../geo/constants";

it("opens the map with accurate totals before downloading any address records", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const path = String(input);
    requests.push(path);
    const file = new URL(`../../public${path}`, import.meta.url);
    return new Response(await readFile(file, "utf8"));
  }) as typeof fetch;
  try {
    const overview = await loadCityOverview();
    assert.deepEqual(requests.sort(), [
      "/data/aggregates.json",
      "/data/hex.json",
      "/data/neighborhoods.geojson",
      "/data/summary.json",
    ]);
    assert.ok(overview.hex.rows.length > 0);
    assert.equal(overview.neighborhoods.features.length, 279);
    assert.ok(
      Object.values(overview.points).every((points) => points.length === 0),
    );

    const series = layerSeries(overview.aggregates, overview.summary, null);
    for (const key of LAYER_ORDER) {
      assert.equal(
        sumRange(series, key, overview.summary.yearRange),
        overview.summary.datasets[key].records,
        `${key} totals must not depend on downloaded address records`,
      );
    }
    const before = neighborhoodCounts(overview, overview.summary.yearRange);
    const points = await loadRecordPoints();
    assert.equal(requests.length, 7);
    assert.ok(requests.every((path) => !path.includes("/permits/")));
    for (const key of ["vacant", "rehab", "demolition"] as const) {
      assert.equal(points[key].length, overview.summary.datasets[key].records);
    }
    assert.deepEqual(
      neighborhoodCounts({ ...overview, points }, overview.summary.yearRange),
      before,
      "Loading address details must not change neighborhood totals",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

it("distinguishes an empty permit neighborhood from a failed download", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(null, { status: 404 })) as typeof fetch;
    const empty = await loadPermits(10);
    assert.equal(empty.length, 0);

    globalThis.fetch = (async () =>
      new Response(null, { status: 503 })) as typeof fetch;
    await assert.rejects(loadPermits(10), /HTTP 503/);
    await assert.rejects(loadCityOverview(), /HTTP 503/);
    await assert.rejects(loadRecordPoints(), /HTTP 503/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
