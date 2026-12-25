# Margin

## ContextCon 07 · Show Your Work

Why did Orchard miss the inventory pilot when the regional brief picked Orchard alone?

Margin lets a reviewer rewind a decision and see exactly which evidence was active. In this fictional pilot, Operations proposes three stores, then removes Orchard because staff need training. A regional brief recommends only Orchard. The planner puts the decision on hold.

Open the demo and choose Replay. Revision 3 shows two competing lists. At revision 4 the owner confirms that only Harbor and Linden are ready. Rewind to v3 and the conflict is still there.

Three deterministic software roles share evidence through Meko MCP. The researcher saves each quote, scope and replacement link to a dedicated datapack. The planner reads every page of memory before comparing the active lists. The auditor retrieves the archived trace and checks every byte. People supply the evidence and the ruling.

We tested 12 fictional retail decisions on Meko Cloud. All 37 historical revisions matched their recorded outcomes. Nine decisions were ready and three remained on hold. A stale approval was rejected. A fresh read after restart recovered the conflict. The v4 archive matched a separate 4,337-byte export.

The audit report includes sources, tool names, timings and recorded responses. A separate verification step exported 12 conversations to Meko and checked all 37 turns. Try decision 11 to see how a venue closure reopened a ruling.

The walkthrough starts with a local SQLite example and switches to the cloud test at 01:05. Codex assisted with development, testing and documentation. The video includes AI-generated narration.

## Explore

[Watch the video](https://crx13827551666-web.github.io/margin-decisions/Margin-Meko-Demo.mp4) · [Replay the decision](https://crx13827551666-web.github.io/margin-decisions/replay.html) · [Open the audit report](https://crx13827551666-web.github.io/margin-decisions/audit.html) · [Browse the source](https://github.com/crx13827551666-web/margin-decisions)

## Run

Open https://crx13827551666-web.github.io/margin-decisions/ to play the video or choose Replay. Select v3, then v4, then v3 again. In Audit report, open decisions 01 and 11. No login is required.

Offline, unzip Margin-Source.zip. Open Margin/examples/audit/Margin-Audit.html. The optional Margin-Audit.zip also includes the interactive replay and the verified v4 trace.

For the app, open a terminal in the Margin folder with Node.js 24. Run node demo.mjs and visit the address it prints. Press Ctrl+C to stop. This temporary SQLite demo needs no API key or packages.

Run node examples/audit/report.mjs --check to verify the saved cloud results. Run node --test test.mjs for the automated suite. See README.md for the separate, optional Meko setup.
