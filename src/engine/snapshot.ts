import { analyzeStaticSource } from "./staticAnalysisCore.js";
import { safeSourcePath } from "./sourcePath.js";
import { sensitivePath, sensitiveText } from "./sensitiveSource.js";
import { utf8Bytes } from "./utf8Bytes.js";

export async function analyzeSnapshot(input: unknown) {
  if (!input || typeof input !== "object") throw Error("Invalid snapshot");
  const { version, path, revision, text } = input as Record<string, unknown>;
  if (
    Object.keys(input).length !== 4 ||
    version !== 1 ||
    typeof path !== "string" ||
    !safeSourcePath(path) ||
    typeof revision !== "string" ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision) ||
    typeof text !== "string" ||
    text.length > 32768 ||
    utf8Bytes(text) > 32768 ||
    /[\0\u2028\u2029]|\r(?!\n)/.test(text)
  )
    throw Error("Invalid snapshot");
  const base = { version, path, revision };
  if (!/\.[cm]?[jt]sx?$/i.test(path)) return { ...base, status: "unsupported", findings: [] };
  if (sensitivePath(path) || sensitiveText(text))
    return { ...base, status: "partial", findings: [] };
  const lines = text.split(/\r?\n/);
  const diff = "@@ -0,0 +1," + lines.length + " @@\n" + lines.map((line) => "+" + line).join("\n");
  const result = await analyzeStaticSource(
    [{ newPath: path, oldPath: path, diff, newFile: true, deletedFile: false }],
    async (name) => (name === path ? text : null),
    revision,
  );
  const findings = result.findings
    .filter((f) => f.evidence && f.evidence.length <= 512)
    .slice(0, 16)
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
