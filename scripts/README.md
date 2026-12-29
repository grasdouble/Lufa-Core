# Repository scripts

- `pnpm validate:docs`: verifies the shared AGENTS block, required Core documentation, local README/AGENTS links, and Node.js and pnpm version consistency. Does not require obsolete design-system or CLAUDE files.
- `pnpm clean`: removes build output, tool caches and every `node_modules`. `clean:lib`, `clean:cache:ts` and `clean:node_module` run one part only.
- `pnpm test:tools`: runs regression tests for these scripts.

`validate-ai-docs.sh` is a compatibility wrapper for the Node validator. All scripts run from the repository root.
