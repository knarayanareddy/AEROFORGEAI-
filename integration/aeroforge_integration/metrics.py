"""Small dependency-free Prometheus text metrics for the service boundary."""
from __future__ import annotations

from collections import defaultdict
import threading
import time


class Metrics:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counters: defaultdict[tuple[str, tuple[tuple[str, str], ...]], int] = defaultdict(int)
        self._latency: defaultdict[str, list[float]] = defaultdict(list)

    def inc(self, name: str, labels: dict[str, str] | None = None, value: int = 1) -> None:
        key = (name, tuple(sorted((labels or {}).items())))
        with self._lock:
            self._counters[key] += value

    def observe(self, name: str, seconds: float) -> None:
        with self._lock:
            values = self._latency[name]
            if len(values) >= 10_000:
                del values[:1_000]
            values.append(seconds)

    def render(self) -> str:
        with self._lock:
            counters = list(self._counters.items())
            latency = {name: list(values) for name, values in self._latency.items()}
        lines = ["# HELP aeroforge_requests_total HTTP requests handled by the service", "# TYPE aeroforge_requests_total counter"]
        for (name, labels), value in counters:
            label_text = ",".join(f'{key}="{value_.replace(chr(34), chr(92)+chr(34))}"' for key, value_ in labels)
            metric = name if not label_text else f"{name}{{{label_text}}}"
            lines.append(f"{metric} {value}")
        for name, values in latency.items():
            if not values:
                continue
            lines.extend([
                f"# TYPE {name}_seconds summary",
                f"{name}_seconds_count {len(values)}",
                f"{name}_seconds_sum {sum(values):.9f}",
            ])
        return "\n".join(lines) + "\n"


def timed(metrics: Metrics, name: str):
    start = time.monotonic()
    class Timer:
        def __enter__(self):
            return self
        def __exit__(self, *_):
            metrics.observe(name, time.monotonic() - start)
    return Timer()
