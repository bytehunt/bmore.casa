import { it } from "node:test";
import assert from "node:assert/strict";
import { mapPadding } from "./viewport";

it("keeps a usable map area on small phones, landscape phones, tablets, and desktops", () => {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [768, 1024],
    [1024, 768],
    [1440, 900],
  ]) {
    const normal = mapPadding(width, height, false);
    const clear = mapPadding(width, height, true);
    for (const padding of [normal, clear]) {
      assert.ok(
        Object.values(padding).every(
          (value) => Number.isFinite(value) && value >= 0,
        ),
      );
      assert.ok(
        width - padding.left - padding.right >= 230,
        `Map width at ${width}×${height}`,
      );
      assert.ok(
        height - padding.top - padding.bottom >= 180,
        `Map height at ${width}×${height}`,
      );
    }
    const area = (padding: typeof normal) =>
      (width - padding.left - padding.right) *
      (height - padding.top - padding.bottom);
    assert.ok(
      area(clear) > area(normal),
      "Hiding the controls should give the map more space",
    );
  }
});
