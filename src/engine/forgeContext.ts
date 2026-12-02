import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, sep } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";
import { safeSourcePath } from "./sourcePath.js";
import { sensitivePath, sensitiveText } from "./sensitiveSource.js";

const safePath = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (p) => safeSourcePath(p) && !sensitivePath(p) && !sensitiveText(p) && /^[\w. /-]+$/.test(p),
  );
const paths = z.array(safePath).max(250);
const response = z.object({
  repositoryId: z.literal("review"),
  files: paths,
  directories: paths,
  truncated: z.boolean(),
});
const architecture = z.object({
  repositoryId: z.literal("review"),
  majorModules: z.array(z.object({ path: safePath })).max(120),
  truncated: z.boolean(),
});
const dependencies = z.object({
  repositoryId: z.literal("review"),
  dependencies: z
    .array(
      z.object({
        name: z
          .string()
          .max(128)
          .regex(/^(?:@[\w.-]+\/)?[\w.-]+$/)
          .refine((n) => !sensitiveText(n)),
      }),
    )
    .max(250),
  truncated: z.boolean(),
});
export type ForgeContext = {
  status: "off" | "available" | "unavailable";
  paths: string[];
  truncated: boolean;
  durationMs: number;
  modules?: string[];
  directDependencies?: string[];
  metadataIncomplete?: boolean;
};
export async function inspectForgeContext(
  root: string,
  changed: string[],
  signal?: AbortSignal,
): Promise<ForgeContext> {
  const started = Date.now();
  const finish = (status: ForgeContext["status"], paths: string[] = [], truncated = false) => ({
    status,
    paths,
    truncated,
    durationMs: Date.now() - started,
  });
  const entry = process.env.AETHER_FORGE_SERVER,
    approved = process.env.AETHER_FORGE_ROOT;
  if (!entry && !approved) return finish("off");
  let client: Client | undefined, transport: StdioClientTransport | undefined;
  try {
    if (!entry || !approved || !isAbsolute(entry) || !isAbsolute(approved))
      return finish("unavailable");
    const [server, expected, actual] = await Promise.all([
      realpath(entry),
      realpath(approved),
      realpath(root),
    ]);
    const rel = relative(actual, server);
    if (
      actual !== expected ||
      basename(server) !== "index.mjs" ||
      basename(dirname(server)) !== "src" ||
      !(isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep))
    )
      return finish("unavailable");
    const deadline = AbortSignal.timeout(8000);
    const stop = signal ? AbortSignal.any([deadline, signal]) : deadline;
    stop.throwIfAborted();
    transport = new StdioClientTransport({
      command: process.execPath,
      args: [server],
      cwd: dirname(server),
      env: {
        MCP_REPOSITORIES: JSON.stringify({ review: actual }),
        MCP_MAX_FILES: "120",
        MCP_MAX_OUTPUT_BYTES: "32768",
      },
      stderr: "ignore",
      maxBufferSize: 65536,
    });
    client = new Client({ name: "aetherreview-context", version: "1.0.0" }, { capabilities: {} });
    await client.connect(transport, { signal: stop, timeout: 8000 });
    const version = client.getServerVersion();
    if (version?.name !== "mcp-forge" || !/^1\./.test(version.version))
      return finish("unavailable");
    const list = await client.listTools({}, { signal: stop });
    const allows = (name: string) =>
      list.tools.some(
        (t) =>
          t.name === name &&
          t.annotations?.readOnlyHint === true &&
          t.annotations.openWorldHint === false,
      );
    if (!allows("list_project_files")) return finish("unavailable");
    const result = await client.callTool(
      {
        name: "list_project_files",
        arguments: { repository: "review", maxFiles: 120, maxDepth: 5 },
      },
      undefined,
      { signal: stop },
    );
    if (result.isError) return finish("unavailable");
    const data = response.parse(result.structuredContent);
    const changedSet = new Set(changed);
    const nearby = data.files.filter(
      (p) =>
        !changedSet.has(p) &&
        changed.some((f) => {
          const parent = dirname(f),
            stem = basename(f).replace(/\.[^.]+$/, "");
          return (
            (parent !== "." && dirname(p) === parent) ||
            basename(p).startsWith(stem + ".") ||
            p === "tsconfig.json" ||
            p === "package.json"
          );
        }),
    );
    const summary: ForgeContext = finish(
      "available",
      [...new Set(nearby)].slice(0, 12),
      data.truncated || nearby.length > 12,
    );
    const metadata = async (name: string) => {
      if (!allows(name)) return undefined;
      const reply = await client!.callTool(
        { name, arguments: { repository: "review" } },
        undefined,
        { signal: stop },
      );
      return reply.isError ? undefined : reply.structuredContent;
    };
    const [arch, deps] = await Promise.all([
      metadata("project_architecture")
        .then((v) => architecture.safeParse(v))
        .catch(() => undefined),
      metadata("repo_dependencies")
        .then((v) => dependencies.safeParse(v))
        .catch(() => undefined),
    ]);
    signal?.throwIfAborted();
    if (arch?.success) {
      const related = arch.data.majorModules
        .map((m) => m.path)
        .filter((p) => changed.some((f) => f.startsWith(p + "/")));
      summary.modules = related.slice(0, 8);
      summary.truncated ||= arch.data.truncated || related.length > 8;
    }
    if (deps?.success) {
      summary.directDependencies = deps.data.dependencies.map((d) => d.name).slice(0, 12);
      summary.truncated ||= deps.data.truncated || deps.data.dependencies.length > 12;
    }
    summary.metadataIncomplete = !arch?.success || !deps?.success;
    summary.durationMs = Date.now() - started;
    return summary;
  } catch {
    signal?.throwIfAborted();
    return finish("unavailable");
  } finally {
    await client?.close().catch(() => {});
    await transport?.close().catch(() => {});
  }
}
