/** aetherreview — bare command opens the TUI; subcommands for scripting. */

import { Command, Option } from "commander";
import { stripVTControlCharacters } from "node:util";

import {
  HOME,
  gitlabUrl,
  loadCredentials,
  parseReviewerEndpoint,
  resetAll,
  reviewerConfigured,
  reviewerSettings,
} from "../engine/config.js";
import { runReview, type ReviewTarget } from "../engine/pipeline.js";
import { parsePrLink, validProjectId } from "../engine/prLink.js";
import { diagnoseReviewer } from "../engine/providers.js";
import {
  coverageText,
  meetsGate,
  renderMarkdown,
  renderSarif,
  renderRdjson,
} from "../engine/report.js";
import type { Severity } from "../engine/types.js";

interface ReviewCliOptions {
  forge?: string;
  repo?: string;
  pr?: string;
  publish?: boolean;
  json?: boolean;
  format?: "terminal" | "json" | "markdown" | "sarif" | "rdjson";
  interactive?: boolean;
  mode?: "static" | "ai" | "hybrid";
  analysis?: "ai" | "static" | "hybrid";
  failOn?: Severity;
  verbose?: boolean;
  quiet?: boolean;
  staged?: boolean;
  unstaged?: boolean;
  base?: string;
  head?: string;
  includeUntracked?: boolean;
}

const program = new Command();
program.name("aetherreview").description("Local-first static code reviewer").version("2.1.0");

program
  .command("review")
  .description("Review local Git changes, or preview a PR/MR review")
  .argument("[link]", "PR/MR URL, e.g. https://github.com/owner/repo/pull/42")
  .option("--forge <forge>", "github | gitlab")
  .option("--repo <repo>", "'owner/repo' or GitLab project path/ID")
  .option("--pr <number>", "PR / MR number")
  .option("--staged", "review only the Git index")
  .option("--unstaged", "review only unstaged tracked changes")
  .option("--base <revision>", "compare this commit or branch with HEAD or --head")
  .option("--head <revision>", "select the comparison head when using --base")
  .option("--include-untracked", "include non-ignored untracked files in a working-tree review")
  .option("--publish", "authorize posting this review to the forge")
  .addOption(
    new Option(
      "--analysis <mode>",
      "analysis engine (static by default; ai and hybrid are experimental)",
    ).choices(["static", "ai", "hybrid"]),
  )
  .addOption(new Option("--mode <mode>", "analysis engine").choices(["static", "ai", "hybrid"]))
  .option("--interactive", "browse local preview findings in the terminal")
  .option("--json", "write the review outcome as JSON")
  .addOption(
    new Option("--format <format>", "report format").choices([
      "terminal",
      "json",
      "markdown",
      "sarif",
      "rdjson",
    ]),
  )
  .addOption(
    new Option("--fail-on <severity>", "exit 2 when a finding meets this severity").choices([
      "info",
      "warning",
      "critical",
    ]),
  )
  .option("--verbose", "write progress to stderr")
  .option("--quiet", "omit finding details from terminal output")
  .action(async (link: string | undefined, opts: ReviewCliOptions) => {
    if (
      opts.interactive &&
      (!process.stdin.isTTY || !process.stdout.isTTY || opts.json || opts.format || opts.publish)
    )
      throw Error("Interactive findings require a TTY and a terminal preview.");
    if (opts.analysis && opts.mode && opts.analysis !== opts.mode)
      throw Error("Conflicting analysis modes.");
    const flagTarget = opts.forge || opts.repo || opts.pr;
    if (link && flagTarget) throw new Error("Use a PR/MR link or target flags for a review.");
    const localFlags =
      opts.staged || opts.unstaged || opts.base || opts.head || opts.includeUntracked;
    if ((link || flagTarget) && localFlags)
      throw new Error("Use local Git options or a remote review target.");
    if (opts.quiet && opts.verbose) throw new Error("Choose quiet or verbose output.");
    if (opts.json && opts.format && opts.format !== "json")
      throw new Error("--json conflicts with the requested report format.");
    const format = opts.format ?? (opts.json ? "json" : "terminal");
    let target: ReviewTarget | null = null;
    if (link) {
      target = parsePrLink(link);
      if (target?.forge === "gitlab") {
        const configured = new URL(gitlabUrl());
        const pasted = new URL(link);
        if (
          configured.origin !== pasted.origin ||
          !pasted.pathname.startsWith(`${configured.pathname.replace(/\/$/, "")}/`)
        ) {
          throw new Error(
            "The MR link does not match the configured GitLab server. Set GITLAB_URL to that server.",
          );
        }
        const prefix = configured.pathname.replace(/\/$/, "");
        if (prefix) target = parsePrLink(`${pasted.origin}${pasted.pathname.slice(prefix.length)}`);
      }
    } else if (opts.repo && (opts.forge === "github" || opts.forge === "gitlab")) {
      const prNumber = Number(opts.pr);
      if (
        validProjectId(opts.forge, opts.repo) &&
        /^\d+$/.test(opts.pr ?? "") &&
        Number.isSafeInteger(prNumber) &&
        prNumber > 0
      ) {
        target = { forge: opts.forge, projectId: opts.repo, prNumber };
      }
    }
    if (!target && (link || flagTarget))
      throw new Error("Pass a valid PR/MR link or all of --forge --repo --pr.");
    if (!target) {
      if (opts.publish) throw new Error("--publish requires a PR or MR target.");
      if (Number(!!opts.staged) + Number(!!opts.unstaged) + Number(opts.base !== undefined) > 1) {
        throw new Error("Choose one of --staged, --unstaged, or --base.");
      }
      if (opts.head !== undefined && opts.base === undefined)
        throw new Error("--head requires --base.");
      if (opts.includeUntracked && (opts.staged || opts.unstaged || opts.base !== undefined)) {
        throw new Error("--include-untracked is available for working-tree reviews.");
      }
      const local =
        opts.base !== undefined
          ? { mode: "compare" as const, base: opts.base, head: opts.head }
          : {
              mode: opts.staged
                ? ("staged" as const)
                : opts.unstaged
                  ? ("unstaged" as const)
                  : ("working" as const),
              includeUntracked: opts.includeUntracked,
            };
      target = { cwd: process.cwd(), local };
    }

    const settings = reviewerSettings();
    const analysis = opts.analysis ?? opts.mode ?? "static";
    const endpoint = parseReviewerEndpoint(settings.baseUrl);
    if (analysis !== "static" && endpoint)
      console.error(`Reviewer endpoint for repository content: ${endpoint.origin}`);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once("SIGINT", cancel);
    const outcome = await runReview(target, opts.verbose ? console.error : () => {}, {
      publish: opts.publish,
      analysis,
      signal: controller.signal,
    }).finally(() => process.off("SIGINT", cancel));
    if (controller.signal.aborted) process.exitCode = 130;
    else if (outcome.status === "failed" || outcome.status === "partial") process.exitCode = 1;
    else if (
      outcome.status === "completed" &&
      opts.failOn &&
      meetsGate(outcome.result.findings, opts.failOn)
    )
      process.exitCode = 2;
    if (outcome.status === "partial" && format === "rdjson") console.error(outcome.result.summary);
    if (opts.interactive && "result" in outcome) {
      const { browseFindings } = await import("../tui/LocalFindings.js");
      await browseFindings(outcome);
      return;
    }
    if (format === "json") console.log(JSON.stringify({ schemaVersion: 1, ...outcome }));
    else if (format === "sarif") console.log(JSON.stringify(renderSarif(outcome), null, 2));
    else if (format === "rdjson") console.log(JSON.stringify(renderRdjson(outcome)));
    else if (format === "markdown") console.log(renderMarkdown(outcome));
    else if (!("result" in outcome)) console.error(stripVTControlCharacters(outcome.message));
    else {
      console.log(`${opts.publish ? "Published" : "Preview"} · ${outcome.headSha.slice(0, 12)}`);
      console.log(outcome.result.summary);
      if (outcome.coverage)
        for (const line of coverageText(outcome.coverage))
          console.log(stripVTControlCharacters(line));
      if (outcome.omittedFiles)
        console.log(`${outcome.omittedFiles} changed file(s) unavailable or over budget.`);
      for (const finding of opts.quiet ? [] : outcome.result.findings) {
        console.log(
          stripVTControlCharacters(
            `\n${finding.severity} ${finding.file}:${finding.line} ${finding.title}\n${finding.comment}`,
          ),
        );
      }
    }
  });

program
  .command("check-pr")
  .description("Validate a GitHub pull_request event against fetched local Git objects")
  .requiredOption("--event <file>", "GitHub event payload")
  .requiredOption("--repository <owner/repo>", "trusted target repository")
  .requiredOption("--merge-ref <ref>", "locally fetched GitHub synthetic merge ref")
  .option("--github-snapshot", "Bind the event to the verified GitHub runner revisions")
  .action(
    async (opts: {
      event: string;
      repository: string;
      mergeRef: string;
      githubSnapshot?: boolean;
    }) => {
      const { open } = await import("node:fs/promises");
      try {
        const file = await open(opts.event, "r");
        let payload: unknown;
        try {
          const buffer = Buffer.alloc(256 * 1024 + 1);
          const { bytesRead } = await file.read(buffer);
          if (bytesRead >= buffer.length) throw Error("GitHub event exceeded the input limit.");
          payload = JSON.parse(buffer.subarray(0, bytesRead).toString("utf8"));
        } finally {
          await file.close();
        }
        const { prSnapshotRequest, validatePrCheckout, matchesRunner } =
          await import("../engine/prValidation.js");
        const request = prSnapshotRequest(
          process.env.GITHUB_EVENT_NAME ?? "",
          opts.repository,
          payload,
        );
        if (
          opts.githubSnapshot &&
          (!matchesRunner(request, payload, process.env) || !/^[a-f0-9]{40}$/.test(opts.mergeRef))
        ) {
          console.log("# AetherReview · inconclusive\n\nSTALE_EVENT");
          process.exitCode = 1;
          return;
        }
        const result = await validatePrCheckout(
          process.cwd(),
          request,
          opts.mergeRef,
          AbortSignal.timeout(90_000),
        );
        console.log(result.summary);
        if (result.status === "findings") process.exitCode = 2;
        if (result.status === "inconclusive") process.exitCode = 1;
      } catch {
        console.log(
          "# AetherReview · inconclusive\n\nUNSUPPORTED_SNAPSHOT — The event or Git objects could not be verified within the review limits.",
        );
        process.exitCode = 1;
      }
    },
  );

program
  .command("status")
  .description("Connections + model")
  .action(() => {
    const creds = loadCredentials();
    for (const forge of ["github", "gitlab"]) {
      const c = creds[forge];
      if (process.env[`${forge.toUpperCase()}_TOKEN`])
        console.log(`${forge.padEnd(10)} ✓ token from env`);
      else if (c?.user) {
        const expired = c.method === "oauth" && c.expires_at != null && c.expires_at < Date.now();
        const note = expired ? " · token expired (refreshes on next use)" : "";
        console.log(`${forge.padEnd(10)} ✓ ${c.user} (${c.method}, ${c.backend})${note}`);
      } else if (c?.token) console.log(`${forge.padEnd(10)} ✓ stored token`);
      else console.log(`${forge.padEnd(10)} ✗ not connected`);
    }
    const rs = reviewerSettings();
    console.log(
      `${"reviewer".padEnd(10)} ${reviewerConfigured() ? `✓ ${rs.model}` : "✗ not configured"}`,
    );
  });

program
  .command("doctor")
  .description("Check Git, local settings and optional reviewer connectivity")
  .option("--static", "check local static review prerequisites offline (default)")
  .option("--model", "also probe the experimental reviewer endpoint")
  .action(async (opts: { static?: boolean; model?: boolean }) => {
    console.log(
      `Node ${process.version} · static parser supports JS/JSX/TS/TSX and module variants`,
    );
    console.log(
      `Forge context: ${process.env.AETHER_FORGE_SERVER && process.env.AETHER_FORGE_ROOT ? "configured" : "off"}`,
    );
    const { localDiagnostics } = await import("../engine/localGit.js");
    const git = await localDiagnostics(process.cwd());
    console.log(git);
    const { access } = await import("node:fs/promises");
    const { constants } = await import("node:fs");
    const settingsReadable = await access(HOME, constants.R_OK).then(
      () => "readable",
      (error: NodeJS.ErrnoException) => (error.code === "ENOENT" ? "using defaults" : "unreadable"),
    );
    console.log(
      `Settings directory: ${settingsReadable} · output stream: ${process.stdout.writable ? "writable" : "unavailable"}`,
    );
    if (opts.static || !opts.model) {
      if (
        git.startsWith("Local Git snapshot unavailable") ||
        settingsReadable === "unreadable" ||
        !process.stdout.writable
      )
        process.exitCode = 1;
      return;
    }
    const diagnostic = await diagnoseReviewer();
    console.log(diagnostic.message);
    if (!diagnostic.ok) process.exitCode = 1;
  });

program
  .command("reset")
  .description("Reset ALL config: tokens, model, logs")
  .option("-y, --yes", "skip confirmation")
  .action(async (opts) => {
    if (!opts.yes) {
      if (!process.stdin.isTTY) throw new Error("Reset requires --yes in a noninteractive shell.");
      const { createInterface } = await import("node:readline/promises");
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await rl.question(
        `This deletes saved tokens, model configuration and watcher logs in ${HOME}. Type "reset" to confirm: `,
      );
      rl.close();
      if (answer.trim().toLowerCase() !== "reset") {
        console.log("Aborted.");
        return;
      }
    }
    resetAll();
    console.log("✓ All config wiped. Run `aetherreview` to set up again.");
  });

program
  .command("config")
  .description("Show effective non-secret review settings")
  .action(() => {
    console.log(
      JSON.stringify(
        {
          defaultAnalysis: "static",
          forgeContextConfigured: !!(
            process.env.AETHER_FORGE_SERVER && process.env.AETHER_FORGE_ROOT
          ),
          localStatic: true,
        },
        null,
        2,
      ),
    );
  });
async function openDashboard() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      "The dashboard needs an interactive terminal. Run aetherreview --help for CLI commands.",
    );
  }
  const React = await import("react");
  const { render } = await import("ink");
  const { App } = await import("../tui/App.js");
  render(React.createElement(App));
}
program.command("ui").description("Open the interactive dashboard").action(openDashboard);
program.action(openDashboard);

program.parseAsync().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
