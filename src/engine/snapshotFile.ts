import { analyzeStaticSource } from "./staticAnalysisCore.js";
import { sensitivePath, sensitiveText } from "./sensitiveSource.js";

export async function inspectFile(
  path: string,
  revision: string,
  text: string,
  ranges?: readonly (readonly number[])[],
  maxFindings = 16,
) {
  const base = { version: 1, path, revision };
  if (!/\.[cm]?[jt]sx?$/i.test(path)) return { ...base, status: "unsupported", findings: [] };
  if (sensitivePath(path) || sensitiveText(text))
    return { ...base, status: "partial", findings: [] };
  const lines = text.split(/\r?\n/);
  const diff = (ranges ?? [[1, lines.length]])
    .map(
      ([start, end]) =>
        "@@ -0,0 +" +
        start +
        "," +
        (end - start + 1) +
        " @@\n" +
        lines
          .slice(start - 1, end)
          .map((line) => "+" + line)
          .join("\n"),
    )
    .join("\n");
  const result = await analyzeStaticSource(
    [{ newPath: path, oldPath: path, diff, newFile: true, deletedFile: false }],
    async (name) => (name === path ? text : null),
    revision,
    undefined,
    "snapshot",
  );
  const findings = result.findings
    .filter((f) => f.evidence && f.evidence.length <= 512)
    .slice(0, maxFindings)
    .map((f) => ({
      path: f.file,
      line: f.line,
      endLine: f.endLine,
      evidence: f.evidence,
      explanation: f.comment,
      rule: f.rule,
      severity: f.severity,
    }));
  return {
    ...base,
    status:
      result.analyzed === 1 && findings.length === result.findings.length ? "complete" : "partial",
    findings,
  };
}
