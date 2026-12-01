package telemetry

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

func ConfigureLogging(component string) {
	level := slog.LevelInfo
	raw := os.Getenv("ATLAS_LOG_LEVEL")
	err := level.UnmarshalText([]byte(raw))
	if err != nil {
		level = slog.LevelInfo
	}
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: level})).
		With("component", component)
	slog.SetDefault(logger)
	if raw != "" && err != nil {
		logger.Warn("Invalid ATLAS_LOG_LEVEL, using INFO")
	}
}

func Init(ctx context.Context, service string) func(context.Context) error {
	otel.SetTextMapPropagator(propagation.TraceContext{})
	options := []sdktrace.TracerProviderOption{
		sdktrace.WithResource(resource.NewSchemaless(attribute.String("service.name", service))),
	}
	if os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") != "" {
		exporter, err := otlptracegrpc.New(ctx)
		if err != nil {
			slog.Warn("trace exporter unavailable", "error", err)
		} else {
			options = append(options, sdktrace.WithBatcher(exporter))
		}
	}
	provider := sdktrace.NewTracerProvider(options...)
	otel.SetTracerProvider(provider)
	return provider.Shutdown
}

func Incoming(request *http.Request) context.Context {
	return otel.GetTextMapPropagator().Extract(request.Context(), propagation.HeaderCarrier(request.Header))
}

func ContextString(ctx context.Context) string {
	carrier := propagation.MapCarrier{}
	otel.GetTextMapPropagator().Inject(ctx, carrier)
	return carrier.Get("traceparent")
}

func JobContext(ctx context.Context, value string) context.Context {
	return otel.GetTextMapPropagator().Extract(ctx, propagation.MapCarrier{"traceparent": value})
}

func TraceID(ctx context.Context) string {
	id := trace.SpanContextFromContext(ctx).TraceID()
	if id.IsValid() {
		return id.String()
	}
	return ""
}

type Observation struct {
	Visible bool   `json:"atlas_observation"`
	Event   string `json:"event"`
	Service string `json:"service"`
	Run     string `json:"run_id"`
	Job     string `json:"job_id"`
	Trace   string `json:"trace_id"`
	Attempt int    `json:"attempt"`
}

func VisibleEvent(event string) bool {
	switch event {
	case "batch_queued", "lease_claimed", "lease_expired", "execution_started", "execution_finished", "worker_crash_requested", "worker_crash", "worker_slowdown":
		return true
	default:
		return false
	}
}

func Observe(ctx context.Context, event, service, run, job string, attempt int) {
	slog.InfoContext(ctx, "ATLAS observation", "atlas_observation", true, "event", event, "service", service,
		"run_id", run, "job_id", job, "trace_id", TraceID(ctx), "attempt", attempt)
}
