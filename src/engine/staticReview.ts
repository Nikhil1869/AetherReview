import { analyzeStaticSource } from "./staticAnalysisCore.js";
import { findingId } from "./report.js";

export async function analyzeStatic(...args: Parameters<typeof analyzeStaticSource>) {
  const result = await analyzeStaticSource(...args);
  for (const finding of result.findings) finding.id = findingId(finding);
  return result;
}
