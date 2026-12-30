import { SQFT_PER_M2 } from "./catalog";
import type { spaceReport } from "./spaceProgram";

const TONES: Record<string, string> = { work: "#3a9d6e", aisles: "#8fcfae", meeting: "#e8a44e", cabin: "#c77d3a", focus: "#b48ee0", arrival: "#5aa9e6", social: "#e07a8b", support: "#8a93a6", core: "#566074", unknown: "#39424f" };
const sqft = (area: number) => Math.round(area * SQFT_PER_M2).toLocaleString("en-IN");

/** Where every square foot of a drawn floor goes, next to what the brief asks for. */
export function SpaceBudget({ report }: { report: NonNullable<ReturnType<typeof spaceReport>> }) {
  const total = report.lines.reduce((sum, line) => sum + line.area, 0) || 1;
  return (
    <div className="studio-space">
      <div className="studio-stack" role="img" aria-label="Share of the carpet area by use">
        {report.lines.map((line) => (
          <i key={line.use} style={{ width: `${(line.area / total) * 100}%`, background: TONES[line.use] }} />
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">Use</th>
            <th scope="col">Placed</th>
            <th scope="col">Each</th>
            <th scope="col">Sq ft</th>
          </tr>
        </thead>
        <tbody>
          {report.lines.map((line) => (
            <tr key={line.use}>
              <th scope="row">
                <span className="studio-dot" style={{ background: TONES[line.use] }} />
                {line.label}
              </th>
              <td>{line.use === "aisles" ? "" : line.asked !== undefined ? `${line.placed} of ${line.asked}` : line.placed}</td>
              <td>{line.each ? sqft(line.each) : ""}</td>
              <td>{sqft(line.area)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="studio-muted">
        {report.desks ? `${Math.round(report.perPerson)} sq ft of carpet area per workstation, against ${report.asked} in the brief.` : "Generate to place the workstations."}
      </p>
    </div>
  );
}
