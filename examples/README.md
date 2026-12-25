# Margin • Challenge 07 • Show Your Work

**Why was Orchard left out of the inventory pilot?** The regional brief recommends Orchard alone. Operations says the other two stores are ready. Margin pauses the plan while both claims stand. The pilot owner then confirms that only Harbor and Linden have trained staff.

## Reproduce the decision locally

Use Node.js 24. The local demo needs no packages or account. From the repository root, run

```sh
node demo.mjs --check
node demo.mjs
```

The first command checks four revisions and replays the disputed one. The second command opens an isolated local journal. Visit the printed loopback URL. Choose **Replay** and select v3. Expand **Decision trace**, then choose **Back to latest**. Compare the two active claims at v3 with the single owner ruling at v4. Select **Export trace** at each revision. Press Control+C in the terminal to discard this temporary demonstration.

## Inspect a recorded run

These six JSON files come from one local SQLite journal on Node.js 24.18.0. The local HTTP service restarted twice, after v2 and after v4. Each file uses the same fields as **Export trace**. A separate run creates different IDs and timestamps.

| Checkpoint | Evidence and expected result |
| --- | --- |
| [v1](v1.json) | Three stores. No replacement links. |
| [v2](v2.json) → [restored v2](v2-restored.json) | The correction replaces v1. Both exports contain identical records, the same case ID and distinct read sessions. |
| [v3](v3.json) | Two active claims from v2 and v3. The status is `blocked` and the scope is empty. |
| [Restored v4](v4-restored.json) | The ruling replaces both claims. Its scope is Harbor and Linden. |
| [Replay v3 after v4](v3-replayed.json) | The planner retrieved four revisions and replayed only three. The original conflict remains open in that view. No v4 quote appears. |

A researcher records each human-supplied list. A planner applies explicit replacement links and compares the active sets. An auditor can verify a saved cloud artifact. These are deterministic software roles. The owner supplies the ruling.

## Compare with a live Meko run

The six files here document the local SQLite run. The [separate Meko Cloud run](audit/README.md) contains 12 decisions, 37 historical reads and a verified archive. Use the steps below to run a new example with your own authorized, isolated test account.

1. Use an authorized, empty Meko test datapack and one writer. Each call can consume account allowances. Supply `MEKO_KEY` and `MEKO_DATAPACK_ID` privately to the server through your secret manager. Never include values in the video or repository. From the same Margin directory run `PORT=8661 MEMORY_MODE=meko node server.mjs` on macOS or Linux. Open `http://127.0.0.1:8661/`. Confirm **Meko MCP**, a successful read and an empty journal. Stop on an error or unexpected data.
2. Re-enter the following synthetic data in order. Start with the question **Which stores join the inventory pilot?** Export at every checkpoint. After v2 and v4, stop only the test server after a successful readback. Restart it against the same datapack. Compare the restored records before proceeding.

| Action | Source | Exact evidence | Scope |
| --- | --- | --- | --- |
| Create decision | Operations interview | Start at all three stores. | Harbor, Linden, Orchard |
| Correct v1 | Operations follow-up | Orchard needs more training. | Harbor, Linden |
| Add evidence | Regional brief | Start with Orchard only. | Orchard |
| Resolve conflict | Pilot owner | Only Harbor and Linden have trained staff. | Harbor, Linden |

3. In each live export check `mode: meko`, researcher writes via `memory_add` and planner reads via `memory_get_all`. Confirm all four writes in the dedicated datapack. Compare each source, quote, scope and replacement **by revision** against the local files. Within the same run, IDs and links must survive restarts. Across runs, compare meaning and order, since the IDs, timestamps and tool names differ.
4. Replay v3 after restoring v4. In the planner read step, check `retrieved: 4` and `through: 3`. The output must still be blocked. Return to v4. If an additional cloud write is authorized, choose **Archive & verify in Meko**. Immediately export that view. Compare the displayed SHA-256 with the file's digest before refreshing. A new read creates another session, changing the file bytes.

The client currently supports MCP `2025-06-18`. It requires a memory count and `total_pages` on every response page. If the service negotiates a different version or omits those fields, stop the run. Inspect the response with credentials removed. An unavailable store is never evidence of an empty store.

[Official challenge overview](https://www.hackerearth.com/lp/challenges/contextcon) · [Meko connection guide](https://docs.mekodata.ai/use-meko/connect/) · [MCP tools](https://docs.mekodata.ai/reference/mcp-server/)
