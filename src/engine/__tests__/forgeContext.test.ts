import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const f = vi.hoisted(() => ({
  connect: vi.fn(),
  list: vi.fn(),
  call: vi.fn(),
  close: vi.fn(),
  transport: vi.fn(),
  shutdown: vi.fn(),
  version: vi.fn(),
}));
vi.mock("@modelcontextprotocol/sdk/client/index.js", () => ({
  Client: class {
    connect = f.connect;
    getServerVersion = f.version;
    listTools = f.list;
    callTool = f.call;
    close = f.close;
  },
}));
vi.mock("@modelcontextprotocol/sdk/client/stdio.js", () => ({
  StdioClientTransport: class {
    constructor(params: unknown) {
      f.transport(params);
    }
    close = f.shutdown;
  },
}));
import { inspectForgeContext } from "../forgeContext.js";
let temp: string, root: string;
beforeEach(async () => {
  vi.resetAllMocks();
  f.close.mockResolvedValue(undefined);
  f.shutdown.mockResolvedValue(undefined);
  temp = await mkdtemp(join(tmpdir(), "aether-context-"));
  root = join(temp, "repo");
  await mkdir(root);
  const src = join(temp, "forge", "src");
  await mkdir(src, { recursive: true });
  await writeFile(join(src, "index.mjs"), "");
  vi.stubEnv("AETHER_FORGE_ROOT", root);
  vi.stubEnv("AETHER_FORGE_SERVER", join(src, "index.mjs"));
  f.version.mockReturnValue({ name: "mcp-forge", version: "1.2.0" });
  f.list.mockResolvedValue({
    tools: [
      { name: "list_project_files", annotations: { readOnlyHint: true, openWorldHint: false } },
    ],
  });
  f.call.mockResolvedValue({
    structuredContent: {
      repositoryId: "review",
      files: ["src/a.ts", "src/a.test.ts", "other/unrelated.ts", "src/a.test.ts"],
      directories: ["src"],
      truncated: false,
    },
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(temp, { recursive: true, force: true, maxRetries: 4 });
});
it("discovers one local read capability and returns distinct related metadata", async () => {
  vi.stubEnv("GITHUB_TOKEN", "synthetic-sentinel");
  const r = await inspectForgeContext(root, ["src/a.ts"]);
  expect(r.paths).toEqual(["src/a.test.ts"]);
  expect(r.status).toBe("available");
  expect(f.call.mock.calls[0][0].name).toBe("list_project_files");
  expect(f.transport.mock.calls[0][0]).toMatchObject({
    command: process.execPath,
    maxBufferSize: 65536,
    stderr: "ignore",
  });
  expect(JSON.stringify(f.transport.mock.calls)).not.toContain("synthetic-sentinel");
  expect(f.shutdown).toHaveBeenCalled();
});
it.each([
  "unsupported version",
  "wrong repository",
  "malformed",
  "missing tool",
  "crash",
  "oversized",
  "timeout",
])("reports optional context unavailable on %s", async (reason) => {
  if (reason === "unsupported version")
    f.version.mockReturnValue({ name: "mcp-forge", version: "2.0" });
  else if (reason === "missing tool")
    f.list.mockResolvedValue({ tools: [{ name: "aetherreview_analyze" }] });
  else if (reason === "crash" || reason === "timeout")
    f.connect.mockRejectedValue(new Error(reason));
  else
    f.call.mockResolvedValue({
      structuredContent: {
        repositoryId: reason === "wrong repository" ? "other" : "review",
        files: reason === "oversized" ? Array(260).fill("a.js") : ["../bad"],
        directories: [],
        truncated: false,
      },
    });
  expect((await inspectForgeContext(root, ["a.ts"])).status).toBe("unavailable");
  expect(f.close).toHaveBeenCalled();
  if (reason === "missing tool") expect(f.call).not.toHaveBeenCalled();
});
it("uses only bounded metadata from discovered local read tools", async () => {
  const annotations = { readOnlyHint: true, openWorldHint: false };
  f.list.mockResolvedValue({
    tools: [
      "list_project_files",
      "project_architecture",
      "repo_dependencies",
      "aetherreview_analyze",
    ].map((name) => ({ name, annotations })),
  });
  f.call.mockImplementation(async ({ name }: { name: string }) => ({
    structuredContent: {
      repositoryId: "review",
      truncated: false,
      ...(name === "list_project_files"
        ? { files: ["src/control.ts"], directories: ["src"] }
        : name === "project_architecture"
          ? { majorModules: [{ path: "src" }, { path: "other" }] }
          : { dependencies: [{ name: "@example/library", untrusted: "discarded" }] }),
    },
  }));
  const result = await inspectForgeContext(root, ["src/control.test.ts"]);
  expect(result).toMatchObject({
    status: "available",
    modules: ["src"],
    directDependencies: ["@example/library"],
    metadataIncomplete: false,
  });
  expect(f.call.mock.calls.map(([call]) => call.name)).toEqual([
    "list_project_files",
    "project_architecture",
    "repo_dependencies",
  ]);
});
it("rejects an unapproved root and respects cancellation before launch", async () => {
  expect((await inspectForgeContext(temp, [])).status).toBe("unavailable");
  await expect(inspectForgeContext(root, [], AbortSignal.abort())).rejects.toThrow();
  expect(f.transport).not.toHaveBeenCalled();
});
