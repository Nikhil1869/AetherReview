## AetherReview

AetherReview previews local Git changes, GitHub pull requests and GitLab merge requests from your terminal. A fresh installation checks JavaScript and TypeScript changes with built-in parser rules on a CPU. Local Git review works without credentials.

## Install from source

Use Node.js 22.12 or later and Git.

```bash
# From the CPU-only candidate checkout:
npm ci
npm pack
npm install --global ./aether-review-2.1.0.tgz
aetherreview --version
```

`npm pack` builds the executable. See the [release guide](docs/release.md) for the clean-install test and rollback commands.

## Review local changes

```bash
aetherreview doctor
aetherreview review
aetherreview review --staged --interactive
aetherreview review --base main --format markdown
```

Verified findings include their source location and evidence. A partial review reports missing coverage. The [CLI reference](docs/cli-reference.md) covers the Git targets, formats and optional local MCP Forge context.

## Preview or validate a pull request

```bash
aetherreview review https://github.com/owner/repo/pull/42 --json
```

The GitHub Actions PR check uses deterministic analysis, a read-only token and a job summary. Forge context is optional. See the [workflow and coverage contract](docs/github-actions-design.md).

The legacy AI and hybrid modes are experimental. They require explicit selection and a separately installed SDK. See [experimental configuration](docs/configuration.md) for compatibility details.

## Documentation

- [CLI reference](docs/cli-reference.md) covers Git targets, reports, quality gates, and exit codes.
- [Configuration](docs/configuration.md) covers local and hosted endpoints, credentials, and norms.
- [CPU-only release candidate](docs/cpu-only-release.md) covers the default CLI, automated PR check, new rules and release gates.
- [Multi-file verification and release decision](docs/multi-file-cli-milestone-report.md) records the Windows checks, local-model scores, public regression misses and outstanding release gates. The multi-file candidate is available in the local development checkout.
- [Architecture](docs/architecture.md) and [engine reference](docs/engine-reference.md) describe the review pipeline.
- [Security policy](SECURITY.md) describes where data goes and how to report vulnerabilities.
- [Contributing](CONTRIBUTING.md) and the [release audit](docs/production-audit.md) cover verification and remaining release work.

AetherReview is licensed under the [MIT License](LICENSE).
