import { z } from "zod";

import { DataModeSchema, LocaleSchema } from "./domain-pack.js";

export const WidgetTypeSchema = z.enum([
  "kpi_card",
  "bar_chart",
  "line_chart",
  "bar_list",
  "donut_chart",
  "data_table",
  "timeline",
  "callout",
]);
export type WidgetType = z.infer<typeof WidgetTypeSchema>;

export const WidgetUnitSchema = z.enum([
  "TOMAN",
  "RIAL",
  "COUNT",
  "PERCENT",
  "HOURS",
  "DAYS",
  "NONE",
]);
export type WidgetUnit = z.infer<typeof WidgetUnitSchema>;

export const DeltaSchema = z.object({
  abs: z.number(),
  pct: z.number().nullable(),
  direction: z.enum(["up", "down", "flat"]),
  label: z.string().optional(),
});
export type Delta = z.infer<typeof DeltaSchema>;

export const SourceRefSchema = z.object({
  sourceId: z.string().min(1),
  capabilityId: z.string().min(1),
  manifestVersion: z.string().min(1),
  dataMode: DataModeSchema,
  asOf: z.string().min(1),
});
export type SourceRef = z.infer<typeof SourceRefSchema>;

export const WidgetDrilldownSchema = z.object({
  routeId: z.string().min(1),
  label: z.string().min(1),
  params: z.record(z.string(), z.unknown()).default({}),
});
export type WidgetDrilldown = z.infer<typeof WidgetDrilldownSchema>;

const BaseWidgetFields = {
  id: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  locale: LocaleSchema.default("fa"),
  unit: WidgetUnitSchema.default("NONE"),
  sourceRef: SourceRefSchema,
  drilldown: WidgetDrilldownSchema.optional(),
};

export const KpiCardWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("kpi_card"),
  data: z.object({
    value: z.number(),
    formattedValue: z.string().optional(),
    comparisonLabel: z.string().optional(),
    delta: DeltaSchema.optional(),
  }),
});

export const ChartSeriesSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
});
export type ChartSeries = z.infer<typeof ChartSeriesSchema>;

const ChartRowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.null()]),
);

export const BarChartWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("bar_chart"),
  data: z.object({
    xKey: z.string().min(1),
    series: z.array(ChartSeriesSchema).min(1),
    rows: z.array(ChartRowSchema),
    delta: DeltaSchema.optional(),
  }),
});

export const LineChartWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("line_chart"),
  data: z.object({
    xKey: z.string().min(1),
    series: z.array(ChartSeriesSchema).min(1),
    rows: z.array(ChartRowSchema),
    variant: z.enum(["line", "area"]).default("line"),
  }),
});

export const BarListWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("bar_list"),
  data: z.object({
    items: z.array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        value: z.number(),
        sharePct: z.number().optional(),
        subtitle: z.string().optional(),
      }),
    ),
  }),
});

export const DonutChartWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("donut_chart"),
  data: z.object({
    slices: z.array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        value: z.number(),
      }),
    ),
    centerLabel: z.string().optional(),
  }),
});

export const DataTableWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("data_table"),
  data: z.object({
    columns: z
      .array(
        z.object({
          key: z.string().min(1),
          label: z.string().min(1),
          kind: z
            .enum(["text", "number", "currency", "date", "badge"])
            .default("text"),
        }),
      )
      .min(1),
    rows: z.array(ChartRowSchema),
    totalRows: z.number().int().min(0).optional(),
  }),
});

export const TimelineWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("timeline"),
  data: z.object({
    events: z.array(
      z.object({
        id: z.string().min(1),
        timestamp: z.string().min(1),
        title: z.string().min(1),
        actor: z.string().optional(),
        summary: z.string().optional(),
        severity: z.enum(["info", "warning", "error", "success"]).optional(),
      }),
    ),
  }),
});

export const CalloutWidgetSchema = z.object({
  ...BaseWidgetFields,
  type: z.literal("callout"),
  data: z.object({
    variant: z
      .enum(["info", "success", "warning", "destructive"])
      .default("info"),
    body: z.string().min(1),
  }),
});

export const WidgetSpecSchema = z.discriminatedUnion("type", [
  KpiCardWidgetSchema,
  BarChartWidgetSchema,
  LineChartWidgetSchema,
  BarListWidgetSchema,
  DonutChartWidgetSchema,
  DataTableWidgetSchema,
  TimelineWidgetSchema,
  CalloutWidgetSchema,
]);
export type WidgetSpec = z.infer<typeof WidgetSpecSchema>;
