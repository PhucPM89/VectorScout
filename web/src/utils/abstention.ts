export interface SampleAudit {
  hits: number | null;
  total: number | null;
  lowSample: boolean;
  label: string;
}

/**
 * Extracts empirical denominator (k/n) from a callout's evidence string or falls back to map round count.
 * Enforces an honest statistical abstention gate when n < minRounds (default 15 rounds).
 */
export function auditCalloutSample(
  evidence: string,
  fallbackRounds: number,
  minRounds: number = 15
): SampleAudit {
  const m = evidence.match(/(\d+)\s*\/\s*(\d+)/);
  if (m) {
    const hits = parseInt(m[1], 10);
    const total = parseInt(m[2], 10);
    const low = total < minRounds;
    return {
      hits,
      total,
      lowSample: low,
      label: low ? `LOW SAMPLE (${hits}/${total}) — VERIFY VOD` : `VERIFIED (${hits}/${total})`,
    };
  }
  const low = fallbackRounds < minRounds;
  return {
    hits: null,
    total: fallbackRounds,
    lowSample: low,
    label: low ? `LOW SAMPLE (n=${fallbackRounds}) — ABSTAIN` : `n=${fallbackRounds} rds`,
  };
}
