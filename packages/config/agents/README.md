# @grasdouble/lufa_config_agents

Shared AI agent rules for the Grasdouble ecosystem.

## Usage

Add as a devDependency:

```bash
pnpm add -D @grasdouble/lufa_config_agents
```

Add the markers to your repo's `AGENTS.md`, where the shared rules should appear:

```markdown
<!-- BEGIN:AGENTS.shared -->
<!-- END:AGENTS.shared -->
```

Add the sync script to the root `package.json`:

```json
{
  "scripts": {
    "sync:agents": "lufa-agents-sync"
  }
}
```

Then run it from the repository root, and again after each package update:

```bash
pnpm sync:agents
```

The command replaces everything between the markers. Keep repo-specific rules outside them. Use `lufa-agents-sync --local <path-to-Lufa-Core>` to read the rules from a local clone.

## What's included

The shared rules cover cross-repo conventions:

- Self-improvement workflow
- Critical thinking before implementing
- Package Manager — always use pnpm
- RTK — token-optimized CLI
- TypeScript — never call `tsc` directly
- Workflow — no planning files in the repo
- Accessibility — WCAG checklist
- TDD — test before code
- Changesets — naming and content conventions
