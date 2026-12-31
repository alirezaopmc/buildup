import { describe, expect, it } from "bun:test";

import {
  aggregateRecords,
  bucketDateValue,
  normalizeDigits,
  parseLocalizedNumber,
} from "../src/aggregation.js";

describe("aggregation helpers", () => {
  it("normalizes Persian/Arabic digits and formatted currency values", () => {
    expect(normalizeDigits("۱۰٬۱۸۰٬۰۰۰ تومان")).toBe("10,180,000 تومان");
    expect(parseLocalizedNumber("۱۰٬۱۸۰٬۰۰۰ تومان")).toBe(10_180_000);
    expect(parseLocalizedNumber("−۵۸۰,۰۰۰")).toBe(-580_000);
    expect(parseLocalizedNumber("(250.5)")).toBe(-250.5);
    expect(parseLocalizedNumber("not a number")).toBeNull();
  });

  it("buckets ISO and Jalali dates cleanly without timezone shifts", () => {
    expect(bucketDateValue("2026-12-31T23:59:59Z", "day")).toBe("2026-12-31");
    expect(bucketDateValue("2026-12-31T00:00:01Z", "month")).toBe("2026-12");
    expect(bucketDateValue("2026-12-31", "week")).toBe("2026-12-28");
    expect(bucketDateValue("۱۴۰۵/۱۰/۰۹", "day")).toBe("1405/10/09");
    expect(bucketDateValue("۱۴۰۵/۱۰/۰۹", "month")).toBe("1405/10");
  });

  it("computes conditional daily totals with Persian currency strings", () => {
    const rows = [
      { date: "۱۴۰۵/۱۰/۰۸", kind: "دریافتی", amount: "۵٬۶۸۰٬۰۰۰ تومان" },
      { date: "۱۴۰۵/۱۰/۰۸", kind: "برگشت", amount: "۵۸۰٬۰۰۰ تومان" },
      { date: "۱۴۰۵/۱۰/۰۹", kind: "دریافتی", amount: "۴٬۵۰۰٬۰۰۰ تومان" },
      { date: "۱۴۰۵/۱۰/۰۹", kind: "پرداختی", amount: "۹۰۰٬۰۰۰ تومان" },
    ];

    const result = aggregateRecords(rows, {
      groupBy: "date",
      dateGranularity: "day",
      sortDir: "asc",
      metrics: [
        { as: "count", op: "count" },
        {
          as: "gross",
          op: "sum",
          field: "amount",
          where: [{ field: "kind", op: "eq", value: "دریافتی" }],
        },
        {
          as: "reversals",
          op: "sum",
          field: "amount",
          where: [{ field: "kind", op: "eq", value: "برگشت" }],
        },
      ],
    });

    expect(result.totalRecords).toBe(4);
    expect(result.matchedRecords).toBe(4);
    expect(result.totals).toEqual({
      count: 4,
      gross: 10_180_000,
      reversals: 580_000,
    });
    expect(result.groups).toEqual([
      { key: "1405/10/08", count: 2, gross: 5_680_000, reversals: 580_000 },
      { key: "1405/10/09", count: 2, gross: 4_500_000, reversals: 0 },
    ]);
  });

  it("filters ISO and Jalali date strings chronologically instead of by year", () => {
    const rows = [
      { date: "2026-12-22", amount: 550_000 },
      { date: "2026-12-25", amount: 750_000 },
      { date: "2026-12-28T14:30:00Z", amount: 400_000 },
      { date: "2026-12-31", amount: 900_000 },
    ];

    const range = aggregateRecords(rows, {
      filters: [
        { field: "date", op: "gte", value: "2026-12-25" },
        { field: "date", op: "lte", value: "2026-12-31" },
      ],
      sortDir: "asc",
      metrics: [{ as: "total", op: "sum", field: "amount" }],
    });

    expect(range.totalRecords).toBe(4);
    expect(range.matchedRecords).toBe(3);
    expect(range.totals).toEqual({ total: 2_050_000 });

    const exact = aggregateRecords(rows, {
      filters: [{ field: "date", op: "eq", value: "2026-12-25" }],
      sortDir: "asc",
      metrics: [{ as: "total", op: "sum", field: "amount" }],
    });
    expect(exact.matchedRecords).toBe(1);
    expect(exact.totals).toEqual({ total: 750_000 });

    const jalali = aggregateRecords(
      [
        { date: "۱۴۰۵/۱۰/۰۱", amount: 100 },
        { date: "۱۴۰۵/۱۰/۰۹", amount: 250 },
        { date: "1405/10/10", amount: 300 },
      ],
      {
        filters: [
          { field: "date", op: "gte", value: "1405/10/9" },
          { field: "date", op: "neq", value: "1405/10/10" },
        ],
        sortDir: "asc",
        metrics: [{ as: "total", op: "sum", field: "amount" }],
      },
    );
    expect(jalali.matchedRecords).toBe(1);
    expect(jalali.totals).toEqual({ total: 250 });
  });
});
