"""Extract limited, machine-checkable facts from SU2 history and restart fields.

The pointwise Euler metrics are useful diagnostics, not shock validation. No
shock angle or pressure jump is derived for an unstructured mesh here; that
diagnostic (and the coordinate-based topology gate) lives in
`pipeline_diagnostics`, which the wedge pipeline invokes separately.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path


def summarize_history(path: Path, *, density_log10_threshold: float = -8.0) -> dict[str, object]:
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("SU2 convergence history is missing or empty")
    with path.open(newline="", encoding="utf-8-sig") as stream:
        rows = list(csv.DictReader(stream))
    if len(rows) < 3:
        raise ValueError("SU2 convergence history needs at least 3 data rows to assess residual trend")
    columns = {name.strip().lower(): name for name in (rows[0].keys() if rows[0] else []) if name}
    density_key = next((original for normalized, original in columns.items() if "rms_density" in normalized or "rms[rho]" in normalized or normalized.endswith("rms_res[0]")), None)
    if density_key is None:
        raise ValueError(f"no density residual column found; columns={list(columns)}")
    parsed: list[float] = []
    for row_number, row in enumerate(rows, start=2):
        raw = (row.get(density_key) or "").strip()
        try:
            value = float(raw)
        except ValueError as exc:
            raise ValueError(f"invalid density residual at history row {row_number}: {raw!r}") from exc
        if not math.isfinite(value):
            raise ValueError(f"non-finite density residual at history row {row_number}")
        parsed.append(value)
    final = parsed[-1]
    still_decreasing = final < parsed[-2] - 1e-4
    iteration_key = next((original for normalized, original in columns.items() if normalized in {"iteration", "inner_iter", "iter"}), None)
    last_iteration = None
    if iteration_key:
        try:
            last_iteration = int(float(rows[-1][iteration_key]))
        except (ValueError, TypeError):
            raise ValueError("last iteration field is not a finite integer")
    converged = final <= density_log10_threshold and still_decreasing
    return {
        "schema": "aeroforge.su2-history-summary.v1",
        "source": path.name,
        "rows": len(rows),
        "last_iteration": last_iteration,
        "density_residual_log10": final,
        "density_residual_threshold_log10": density_log10_threshold,
        "initial_to_final_decades_dropped": parsed[0] - final,
        "residual_still_decreasing": still_decreasing,
        "residual_gate": {"status": "PASSED" if converged else "NOT_PASSED", "passed": converged},
    }


def summarize_restart(path: Path, *, gamma: float = 1.4) -> dict[str, object]:
    if not math.isfinite(gamma) or not 1.0 < gamma <= 2.0:
        raise ValueError("gamma must be finite and in (1, 2]")
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("SU2 restart field is missing or empty")
    with path.open(newline="", encoding="utf-8-sig") as stream:
        reader = csv.DictReader(stream)
        if not reader.fieldnames:
            raise ValueError("restart CSV has no header")
        columns = {name.strip().strip('"').lower().replace(" ", ""): name for name in reader.fieldnames if name}
        aliases = {
            "pointid": ("pointid",),
            "x": ("x",),
            "y": ("y",),
            "rho": ("density", "rho"),
            "mx": ("momentum_x", "momentumx", "rhou"),
            "my": ("momentum_y", "momentumy", "rhov"),
            "energy": ("energy", "total_energy", "rhoe"),
        }
        field_names: dict[str, str] = {}
        for field, options in aliases.items():
            key = next((columns[name] for name in options if name in columns), None)
            if key is None:
                raise ValueError(f"restart missing required field {field}; fields={list(columns)}")
            field_names[field] = key
        minmax = {key: [math.inf, -math.inf] for key in ("density_kg_m3", "pressure_pa", "velocity_m_s", "mach")}
        totals = {key: 0.0 for key in minmax}
        seen_point_ids: set[float] = set()
        count = 0
        for row_number, row in enumerate(reader, start=2):
            values: dict[str, float] = {}
            for field, column in field_names.items():
                raw = (row.get(column) or "").strip()
                try:
                    value = float(raw)
                except ValueError as exc:
                    raise ValueError(f"restart row {row_number} field {field} is malformed: {raw!r}") from exc
                if not math.isfinite(value):
                    raise ValueError(f"restart row {row_number} field {field} is non-finite")
                values[field] = value
            point_id = values["pointid"]
            # Row order is not trusted here: the statistics are order-independent.
            # Whether these points actually belong to the solve mesh is verified
            # separately against mesh coordinates (pipeline_diagnostics).
            if point_id != int(point_id):
                raise ValueError(f"restart row {row_number} PointID {point_id:g} is not an integer")
            if point_id in seen_point_ids:
                raise ValueError(f"restart row {row_number} PointID {point_id:g} is duplicated")
            seen_point_ids.add(point_id)
            rho = values["rho"]
            if rho <= 0:
                raise ValueError(f"restart row {row_number} has non-positive density")
            u, v = values["mx"] / rho, values["my"] / rho
            speed = math.hypot(u, v)
            pressure = (gamma - 1.0) * (values["energy"] - 0.5 * rho * speed * speed)
            if not math.isfinite(pressure) or pressure <= 0:
                raise ValueError(f"restart row {row_number} has non-positive or non-finite ideal-gas pressure")
            mach = speed / math.sqrt(gamma * pressure / rho)
            metrics = {"density_kg_m3": rho, "pressure_pa": pressure, "velocity_m_s": speed, "mach": mach}
            if not all(math.isfinite(vv) for vv in metrics.values()):
                raise ValueError(f"restart row {row_number} produced a non-finite derived state")
            for name, value in metrics.items():
                minmax[name][0] = min(minmax[name][0], value)
                minmax[name][1] = max(minmax[name][1], value)
                totals[name] += value
            count += 1
    if count < 3:
        raise ValueError("restart needs at least three points")
    return {
        "schema": "aeroforge.su2-field-summary.v1",
        "source": path.name,
        "field_location": "restart points (nodal values)",
        "points": count,
        "equation_of_state": {"model": "calorically-perfect ideal gas", "gamma": gamma},
        "statistics": {
            name: {"min": bounds[0], "max": bounds[1], "mean": totals[name] / count}
            for name, bounds in minmax.items()
        },
        "physics_verification": {"status": "NOT_RUN", "passed": False},
        "limitations": ["derived pressure/Mach assume gamma-law ideal-gas Euler conservative fields", "pointwise extrema are not wall KPIs or an oblique-shock extraction", "mesh topology is verified separately against mesh coordinates by pipeline diagnostics, not in this summary"],
    }


def summarize_run(history_path: Path, restart_path: Path, *, density_log10_threshold: float = -8.0, gamma: float = 1.4) -> dict[str, object]:
    return {
        "schema": "aeroforge.su2-post-summary.v1",
        "history": summarize_history(history_path, density_log10_threshold=density_log10_threshold),
        "field": summarize_restart(restart_path, gamma=gamma),
        "report": "Solver process, residual trend, and conservative-field diagnostics are recorded independently. No physics-validation PASS is issued for this unstructured case.",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("history", type=Path)
    parser.add_argument("--restart", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--density-log10-threshold", type=float, default=-8.0)
    parser.add_argument("--gamma", type=float, default=1.4)
    args = parser.parse_args()
    summary = summarize_run(args.history, args.restart, density_log10_threshold=args.density_log10_threshold, gamma=args.gamma)
    args.out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
