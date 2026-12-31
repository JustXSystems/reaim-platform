"use client";

import { gstLabel } from "./analysis";
import { formatInr } from "./catalog";
import { FeatureButton } from "./StudioFeature";
import type { BoqResult } from "./types";

export function BoqView({
  option,
  quantity,
  rates,
  onRate,
  onReset,
  onExcel,
}: {
  option: string;
  quantity: BoqResult;
  rates: Record<string, number>;
  onRate: (key: string, value: number) => void;
  onReset: () => void;
  onExcel: () => void;
}) {
  const copy = async () => {
    const lines = [
      ["Item", "Quantity", "Rate", "Amount"].join("\t"),
      ...quantity.rows.map((row) => [row.name, `${row.q.toFixed(1)} ${row.unit}`, String(row.rate), String(Math.round(row.q * row.rate))].join("\t")),
      ["Subtotal", "", "", String(Math.round(quantity.sub))].join("\t"),
      [gstLabel(), "", "", String(Math.round(quantity.gst))].join("\t"),
      ["Total", "", "", String(Math.round(quantity.total))].join("\t"),
    ];
    await navigator.clipboard.writeText(lines.join("\n"));
  };

  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>Bill of quantities</h1>
          <p>Option {option}, measured from the plan. Sample rates: type your own.</p>
        </div>
        <div className="studio-page-actions">
          <FeatureButton feature="boq.excel" type="button" onClick={onExcel}>
            Download Excel
          </FeatureButton>
          <FeatureButton feature="boq.copy" type="button" onClick={() => void copy()}>
            Copy table
          </FeatureButton>
          {Object.keys(rates).length ? (
            <FeatureButton feature="boq.reset" type="button" onClick={onReset}>
              Reset rates
            </FeatureButton>
          ) : null}
        </div>
      </div>
      <table className="studio-table">
        <thead>
          <tr>
            <th>Item</th>
            <th className="n">Quantity</th>
            <th className="n">Rate ₹</th>
            <th className="n">Amount</th>
          </tr>
        </thead>
        <tbody>
          {quantity.rows.map((row, index) => {
            const heading = index === 0 || quantity.rows[index - 1].g !== row.g ? row.g : "";
            return (
              <FragmentRows
                key={row.key}
                heading={heading}
                row={row}
                onRate={onRate}
              />
            );
          })}
          <tr className="group">
            <td colSpan={3}>Subtotal</td>
            <td className="n">{formatInr(quantity.sub)}</td>
          </tr>
          <tr>
            <td colSpan={3}>{gstLabel()}</td>
            <td className="n">{formatInr(quantity.gst)}</td>
          </tr>
          <tr>
            <td colSpan={3}>
              <strong>Total</strong>
            </td>
            <td className="n">
              <strong>{formatInr(quantity.total)}</strong>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function FragmentRows({
  heading,
  row,
  onRate,
}: {
  heading: string;
  row: BoqResult["rows"][number];
  onRate: (key: string, value: number) => void;
}) {
  return (
    <>
      {heading ? (
        <tr className="group">
          <td colSpan={4}>{heading}</td>
        </tr>
      ) : null}
      <tr>
        <td>{row.name}</td>
        <td className="n">
          {row.q.toFixed(1)} {row.unit}
        </td>
        <td className="n">
          <input
            type="number"
            min={0}
            aria-label={`Rate for ${row.name}`}
            value={row.rate}
            onChange={(event) => onRate(row.key, Number(event.target.value))}
          />
        </td>
        <td className="n">{formatInr(row.q * row.rate)}</td>
      </tr>
    </>
  );
}
