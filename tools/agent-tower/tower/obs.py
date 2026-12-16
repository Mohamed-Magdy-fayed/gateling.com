"""Observability layer: one OpenTelemetry trace per request, one span per layer, written as JSON lines.
The same spans can be sent to Langfuse or Phoenix over OTLP instead of the file."""
import json, os, threading, time
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor, SpanExporter, SpanExportResult
from . import config

_lock = threading.Lock()

class JsonlExporter(SpanExporter):
    def __init__(self, path):
        self.path = path
        os.makedirs(os.path.dirname(path), exist_ok=True)
    def export(self, spans):
        with _lock, open(self.path, "a", encoding="utf-8") as f:
            for s in spans:
                f.write(json.dumps({
                    "trace_id": format(s.context.trace_id, "032x"),
                    "span": s.name,
                    "parent": format(s.parent.span_id, "016x") if s.parent else None,
                    "ms": round((s.end_time - s.start_time) / 1e6, 1),
                    "attrs": dict(s.attributes or {}),
                }, ensure_ascii=False) + "\n")
        return SpanExportResult.SUCCESS
    def shutdown(self):
        pass

_provider = TracerProvider()
_provider.add_span_processor(SimpleSpanProcessor(JsonlExporter(config.TRACE_PATH)))
trace.set_tracer_provider(_provider)
tracer = trace.get_tracer("hermes-tower")

def _clean(v):
    if isinstance(v, (str, bool, int, float)):
        return v
    return json.dumps(v, ensure_ascii=False)[:2000]

class LayerLog:
    """Collects what each layer did for one request, and mirrors it onto the span."""
    def __init__(self, on_add=None):
        self.layers = []
        self.on_add = on_add
    def add(self, layer, span, **facts):
        facts = {k: v for k, v in facts.items() if v is not None}
        entry = {"layer": layer, **facts}
        self.layers.append(entry)
        if self.on_add:
            self.on_add(entry)
        for k, v in facts.items():
            span.set_attribute(f"tower.{k}", _clean(v))

def now_ms():
    return time.perf_counter() * 1000
