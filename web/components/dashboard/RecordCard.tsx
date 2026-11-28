"use client";

import { ExternalLink, X } from "lucide-react";
import { LAYERS } from "@/lib/geo/constants";
import type { RecordDetail } from "@/lib/data/types";

export default function RecordCard({
  record,
  onClose,
}: {
  record: RecordDetail;
  onClose: () => void;
}) {
  return (
    <section className="record-card" aria-label="Selected public record">
      <div className="record-heading">
        <div>
          <div className="eyebrow" style={{ color: LAYERS[record.layer].hex }}>
            {LAYERS[record.layer].short}
          </div>
          <h3>{record.title}</h3>
          <p>{record.neighborhood ?? "Neighborhood not assigned"}</p>
        </div>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="Close record"
        >
          <X size={18} />
        </button>
      </div>
      <span className="record-status">{record.status}</span>
      <dl>
        {record.fields.map((field) => (
          <div key={field.label}>
            <dt>{field.label}</dt>
            <dd>{field.value}</dd>
          </div>
        ))}
      </dl>
      <div className="record-notes">
        {record.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
      <a href={record.sourceUrl} target="_blank" rel="noreferrer">
        View original source <ExternalLink size={13} />
      </a>
    </section>
  );
}
