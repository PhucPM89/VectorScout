import { describe, expect, it } from "vitest";
import { auditCalloutSample } from "../abstention";

describe("VectorScout v2.0 Small-Sample Abstention Gate", () => {
  it("flags low-sample tendencies (n < 15) from explicit k/n evidence denominators", () => {
    const res = auditCalloutSample("4/6 def rds · Wilson 95% CI [22%-96%]", 120, 15);
    expect(res.hits).toBe(4);
    expect(res.total).toBe(6);
    expect(res.lowSample).toBe(true);
    expect(res.label).toContain("LOW SAMPLE");
  });

  it("passes tendencies with sufficient empirical sample (n >= 15)", () => {
    const res = auditCalloutSample("73/146 def rds · 95% CI [42%-58%]", 146, 15);
    expect(res.hits).toBe(73);
    expect(res.total).toBe(146);
    expect(res.lowSample).toBe(false);
    expect(res.label).toBe("VERIFIED (73/146)");
  });

  it("falls back cleanly to map round count when evidence lacks k/n", () => {
    const low = auditCalloutSample("Recent patch shift detected", 9, 15);
    expect(low.lowSample).toBe(true);
    const high = auditCalloutSample("Recent patch shift detected", 42, 15);
    expect(high.lowSample).toBe(false);
  });
});
