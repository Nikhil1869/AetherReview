import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import { inspectFile } from "./snapshotFile.js";
import { safeSourcePath } from "./sourcePath.js";
import { utf8Bytes } from "./utf8Bytes.js";

function check(condition: unknown): asserts condition {
  if (!condition) throw Error("Invalid snapshot set");
}
function fields(v: unknown, keys: string[]): asserts v is Record<string, unknown> {
  check(
    v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).length === keys.length &&
      keys.every((k) => Object.hasOwn(v, k)),
  );
}
function bounded(v: unknown, maximum: number): asserts v is number {
  check(typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= maximum);
}
// The offline QuickJS guest has neither TextEncoder nor Node crypto.
export function sourceDigest(s: string) {
  const encoded = encodeURIComponent(s).replace(/%([0-9a-f]{2})/gi, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  return bytesToHex(sha256(Uint8Array.from(encoded, (ch) => ch.charCodeAt(0))));
}
export async function analyzeSnapshotSet(request: unknown) {
  fields(request, ["version", "repository", "revision", "snapshotId", "mode", "limits", "files"]);
  const { version, repository, revision, snapshotId, mode, limits, files } = request;
  check(
    version === 2 &&
      mode === "static" &&
      typeof repository === "string" &&
      /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(repository),
  );
  check(typeof revision === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision));
  fields(limits, ["maxFiles", "maxFileBytes", "maxTotalBytes", "maxFindings"]);
  const { maxFiles, maxFileBytes, maxTotalBytes, maxFindings } = limits;
  bounded(maxFiles, 16);
  bounded(maxFileBytes, 32768);
  bounded(maxTotalBytes, 131072);
  bounded(maxFindings, 16);
  check(Array.isArray(files) && files.length && files.length <= maxFiles);
  let bytes = 0;
  const seen = new Set<string>();
  const selected = files.map((f: unknown) => {
    fields(f, ["path", "text", "sha256", "language", "ranges"]);
    const { path, text, sha256: digest, language, ranges } = f;
    check(
      typeof path === "string" &&
        path.length <= 256 &&
        safeSourcePath(path) &&
        path
          .split("/")
          .every(
            (p) =>
              /^[\w. -]+$/.test(p) &&
              !/[ .]$/.test(p) &&
              !/^(?:con|nul|aux|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
          ),
    );
    check(!seen.has(path.toLowerCase()));
    seen.add(path.toLowerCase());
    check(
      typeof text === "string" &&
        text.length <= maxFileBytes &&
        // eslint-disable-next-line no-control-regex -- the snapshot transport rejects binary control bytes
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u2028\u2029]|\r(?!\n)/.test(text),
    );
    const size = utf8Bytes(text);
    bytes += size;
    check(size <= maxFileBytes && bytes <= maxTotalBytes && sourceDigest(text) === digest);
    check(
      language ===
        (/\.[cm]?tsx?$/i.test(path)
          ? "typescript"
          : /\.[cm]?jsx?$/i.test(path)
            ? "javascript"
            : "unsupported"),
    );
    const lines = text.split(/\r?\n/);
    const count = lines.length - (lines.at(-1) === "" ? 1 : 0);
    check(ranges === null || (Array.isArray(ranges) && ranges.length <= 128));
    let previous = 0;
    for (const range of ranges ?? []) {
      check(Array.isArray(range) && range.length === 2);
      const [start, end] = range;
      bounded(start, count);
      bounded(end, count);
      check(start > previous && end >= start);
      previous = end;
    }
    return { path, text, digest, language, ranges: ranges as number[][] | null };
  });
  const identity = [
    2,
    repository,
    revision,
    mode,
    [maxFiles, maxFileBytes, maxTotalBytes, maxFindings],
    selected.map((f) => [f.path, f.digest, f.language, f.ranges]),
  ];
  check(sourceDigest(JSON.stringify(identity)) === snapshotId);
  const results = [];
  let remaining = maxFindings;
  for (const f of selected) {
    const result = await inspectFile(f.path, revision, f.text, f.ranges ?? undefined, remaining);
    remaining -= result.findings.length;
    results.push({
      path: f.path,
      sha256: f.digest,
      language: f.language,
      status: result.status,
      findings: result.findings,
    });
  }
  return {
    version,
    repository,
    revision,
    snapshotId,
    mode,
    status: results.every((f) => f.status === "complete") ? "complete" : "partial",
    files: results,
  };
}
