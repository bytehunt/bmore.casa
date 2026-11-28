"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { MapPin, Search, X } from "lucide-react";
import { LAYERS, type LayerKey } from "@/lib/geo/constants";
import type { CityData, PointSet } from "@/lib/data/types";

export type SearchHit =
  | { kind: "neighborhood"; index: number }
  | { kind: "record"; layer: LayerKey; index: number };
interface Row {
  hit: SearchHit;
  title: string;
  subtitle: string;
  color?: string;
}
const normalize = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
export default function SearchBox({
  data,
  permits,
  onSelect,
  onRequestRecords,
  recordsStatus = "ready",
}: {
  data: CityData;
  permits: PointSet | null;
  onSelect: (hit: SearchHit) => void;
  onRequestRecords?: () => void;
  recordsStatus?: "idle" | "loading" | "ready" | "error";
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const rows = useMemo<Row[]>(() => {
    const q = normalize(query);
    if (q.length < 2) return [];
    const result: Row[] = [];
    for (const { properties: p } of data.neighborhoods.features) {
      if (result.length >= 3) break;
      if (normalize(p.name).includes(q))
        result.push({
          hit: { kind: "neighborhood", index: p.i },
          title: p.name,
          subtitle: "Neighborhood",
        });
    }
    if (q.length < 3) return result;
    for (const set of [
      data.points.vacant,
      data.points.rehab,
      data.points.demolition,
      ...(permits ? [permits] : []),
    ]) {
      let found = 0;
      for (let i = 0; i < set.length && found < 3 && result.length < 8; i++) {
        if (set.address[i] && normalize(set.address[i]!).includes(q)) {
          result.push({
            hit: { kind: "record", layer: set.layer, index: i },
            title: set.address[i]!,
            subtitle: `${LAYERS[set.layer].short} · ${set.date[i] ?? "No date"}`,
            color: LAYERS[set.layer].hex,
          });
          found++;
        }
      }
    }
    return result;
  }, [query, data, permits]);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const choose = (row: Row) => {
    onSelect(row.hit);
    setQuery(row.title);
    setOpen(false);
    setCursor(-1);
  };
  const expanded = open && query.trim().length >= 2;
  return (
    <div
      ref={root}
      className="search-box"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <div className="search-input">
        <Search size={17} />
        <input
          role="combobox"
          autoComplete="off"
          aria-label="Search address or neighborhood"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={id}
          aria-activedescendant={
            expanded && cursor >= 0 && rows[cursor]
              ? `${id}-${cursor}`
              : undefined
          }
          value={query}
          placeholder="Find a neighborhood or address"
          onFocus={() => {
            setOpen(true);
            onRequestRecords?.();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            if (event.target.value.trim().length >= 3) onRequestRecords?.();
            setCursor(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setCursor((value) => Math.min(value + 1, rows.length - 1));
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setCursor((value) => Math.max(0, value - 1));
            }
            if (event.key === "Enter" && open && rows[Math.max(0, cursor)]) {
              event.preventDefault();
              choose(rows[Math.max(0, cursor)]);
            }
            if (event.key === "Escape") {
              event.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {query ? (
          <button
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setOpen(false);
            }}
          >
            <X size={15} />
          </button>
        ) : (
          <span className="search-hint">⌕</span>
        )}
      </div>
      {expanded && (
        <div
          className="search-results"
          role="listbox"
          id={id}
          aria-label="Search results"
        >
          {rows.length === 0 ? (
            <p role="status">
              {recordsStatus === "loading"
                ? "Loading address records… Neighborhood search is ready."
                : recordsStatus === "error"
                  ? "Address search couldn’t load. Try again, or choose a neighborhood."
                  : "No matches. Try a street or neighborhood name."}
            </p>
          ) : (
            rows.map((row, i) => (
              <button
                key={i}
                role="option"
                aria-selected={cursor === i}
                id={`${id}-${i}`}
                className={cursor === i ? "selected" : ""}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(row)}
              >
                <MapPin size={15} style={{ color: row.color }} />
                <span>
                  <strong>{row.title}</strong>
                  <small>{row.subtitle}</small>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
