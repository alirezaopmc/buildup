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
});
