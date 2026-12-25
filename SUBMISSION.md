## Project title

Margin

## Short description

Replay a planning decision to see which sources disagreed, why the planner paused and who resolved the conflict.

## Project description

Why did the planner leave Orchard out of the inventory pilot when the regional brief recommended Orchard alone?

In this fictional demo, Operations first proposes three stores, then removes Orchard because its staff need more training. The regional brief arrives next. Does it override that correction?

Replay revision 3 in Margin. Both sources are still active, so the planner withholds its recommendation. A correction must specify which statement it replaces. The regional brief is independent. Return to revision 4 to read the pilot owner’s ruling. Only Harbor and Linden have trained staff, so those two stores can proceed.

Reviewers can export the evidence, revision links, tool calls and outcome for that question alone. A fresh session can reconstruct the decision without the original chat.

The included audit report covers 12 distinct fictional retail decisions. Nine finish with a recommendation and three stay on hold. The planner reproduced all 37 historical revisions. In one case, the service rejected a stale ruling. After a restart the conflict was still visible, and the owner could review it before deciding.

Margin uses deterministic rules for three roles. People supply each quote and the list of stores it supports. In Meko mode, the researcher saves each entry to a dedicated datapack through MCP. The planner reads every page of memory to avoid missing a correction that ranks low in search. It can archive the trace as a Meko artifact for the auditor to retrieve and verify byte for byte.

The demo uses local SQLite. A local test exercised the MCP protocol. Live Meko Cloud verification is still pending.

Codex assisted with development, testing and documentation. The local walkthrough includes AI-generated narration.

## Challenge

07 · Best Auditability · Show Your Work

## GitHub repository

https://github.com/crx13827551666-web/margin-decisions
