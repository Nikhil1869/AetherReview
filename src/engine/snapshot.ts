export { analyzeSnapshotSet } from "./snapshotSet.js";
import { inspectFile } from "./snapshotFile.js";
import { safeSourcePath } from "./sourcePath.js";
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
  return inspectFile(path, revision, text);
}
