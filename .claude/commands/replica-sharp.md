---
description: Continue the Sharpyield-inspired feature list in sharpyield-plan.md, one item per PR
---

Work on the next item of the Sharpyield-inspired feature plan.

1. Read `sharpyield-plan.md` and `CLAUDE.md`. Check `git log origin/master` and the open PRs to see which items are already done; the next item is the first one not merged.
2. If the user named an item in the arguments below, do that one instead.
3. Tell the user, in Portuguese, which item you are starting and what it will contain, then build it:
   - Use the Sharpyield MCP connector (load its tools with ToolSearch "Sharpyield") to read how Sharpyield explains the number (`explain_calculation`) and to cross-check our result on the user's real portfolio. Never put the user's figures in code, commits, PRs, tests or docs.
   - Follow `design-rules.md`, interface text in European Portuguese, release bump, `npm run build`, Playwright check with made-up data, as CLAUDE.md says.
4. Open a PR for the item, mark it done in `sharpyield-plan.md` in the same PR, and wait for "Faz merge".

$ARGUMENTS
