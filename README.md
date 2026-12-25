# Margin

Margin answers a practical research question. Which people, sites or features belong in a decision, and what evidence supports that list?

Keep a separate journal for each question. A correction retires a specific source. Independent sources that disagree put the decision on hold. An owner can resolve the conflict without losing the earlier record. Open a new planning session or replay any revision to see why the scope changed.

[Watch the local demo, 1 min 16 s (MP4)](https://raw.githubusercontent.com/crx13827551666-web/margin-decisions/main/demo/Margin-Local-Demo.mp4) · [English captions (SRT)](https://raw.githubusercontent.com/crx13827551666-web/margin-decisions/main/demo/Margin-Local-Demo.en.srt)

Watch two sources put a decision on hold, then rewind the ruling. The recording uses a fictional SQLite case. Live Meko Cloud verification is pending. The video includes AI-generated narration.

## Audit twelve decisions

The [audit report and raw traces](examples/audit/README.md) cover twelve distinct fictional retail decisions. Nine finish with a recommendation, and three stay on hold. Compare decision 01, where a stale approval failed before a restart, with decision 11, where a later report reopened an earlier ruling.

Download the repository and open `examples/audit/Margin-Audit.html` locally. Verify the 37 recorded revisions with `node examples/audit/report.mjs --check`. The report is based on local HTTP responses. It includes the submitted evidence, source links, observed request timings and the planner’s decision for each turn.

## Why did Orchard drop out?

Read [the two active claims at revision 3](examples/v3-replayed.json) and [the owner’s ruling at revision 4](examples/v4-restored.json). Both examples come from the same fictional SQLite case, after a restart. In v3 the pilot is on hold. In v4 only Harbor and Linden proceed. [Follow the evidence through both restarts](examples/README.md).

## Replay the inventory pilot

Use Node.js 24. No package installation is needed. In this directory run

```sh
node demo.mjs
```

Open the address printed in the terminal. **Replay** revision 3 to inspect the two active recommendations. Operations recommends Harbor and Linden. The regional brief names only Orchard. Select **Back to latest** to read the owner's reason for choosing Harbor and Linden at revision 4.

The demo submits [four fictional statements](inventory.json) through the local service. It creates an isolated, temporary SQLite journal even when the shell is configured for Meko. Press Control+C to discard the demo session. For a noninteractive check run `node demo.mjs --check`.

## Keep a journal between sessions

Run the following command with the default local configuration

```sh
node server.mjs
```

Open [Margin](http://127.0.0.1:8660/). The dot in the header identifies the active store. **Local memory** keeps the journal on this computer. To stop the server, press Control+C.

Use Margin on a trusted personal computer. The server accepts connections on numeric loopback only. Anyone who can access that local service can read the journal and enter a ruling. Roles describe who provided the evidence. The app does not authenticate a project owner. Keep the service off shared networks and avoid public tunnels.

## Record and review a decision

1. Enter the decision question, a source name and the evidence. List the items that source supports. Use commas or line breaks between names. Select **Create decision**.
2. If the speaker corrects one statement, select **Correct** on that source. Save the corrected evidence and its full scope. The older source remains readable.
3. Use **Add evidence** for an independent statement. Two active lists match when they contain the same names, ignoring item order, letter case and surrounding whitespace. The planner never infers a list from the quote. Each list accepts 1 to 50 unique items, each up to 80 characters.
4. When the lists differ, the planner withholds the scope. Choose **Resolve conflict**. Enter the owner's name or role and the reason. Select an existing scope or enter a new list. **Confirm ruling** supersedes all active sources.
5. Use **Replay** to inspect a past version. **Back to latest** restores the editable view. **New session** rereads memory with a fresh session ID and no previous chat.
6. Select **Export trace** to download this decision through the selected revision. The file contains quotes and names. Check it before sharing. Other decisions stay out of the export.

### Example for a test account

Use these fictional inputs to check the rule. Start with the question "Which stores join the inventory pilot?"

| Entry | Source | Evidence | Scope |
| --- | --- | --- | --- |
| First source | Operations interview | Start at all three stores. | Harbor, Linden, Orchard |
| Correct v1 | Operations follow-up | Orchard needs more training. | Harbor, Linden |
| Independent source | Regional brief | Start with Orchard only. | Orchard |
| Owner ruling | Pilot owner | Only Harbor and Linden have trained staff. | Harbor, Linden |

At v3, inspect the conflict between v2 and v3. After v4, the latest plan contains Harbor and Linden. Replaying v3 still shows a hold. Stop and restart the service to check that a fresh session recovers v4.

## Connect to Meko

Use an authorized, dedicated, empty [Meko Cloud datapack](https://cloud.mekodata.ai/). Use only approved synthetic test entries. Reserve each datapack for one Margin server. A SQLite lock in the OS temporary directory prevents two local servers sharing that directory from writing to the same datapack ID. It releases when the process exits, even after a crash. It cannot coordinate across computers, containers, separate temporary directories or other Meko clients. Keep all other writers out. Two independent writers can append the same sequence number and make the journal unreadable. Meko calls consume account allowances. The local and cloud stores are separate and the app never transfers a local journal into Meko.

1. Supply `MEKO_KEY` and `MEKO_DATAPACK_ID` to the server process through your secret manager. Keep the key out of source code, screenshots and recording scripts. See [Meko's connection guide](https://docs.mekodata.ai/use-meko/connect/).
2. Stop the local instance. Run the command below in a shell with those variables. The demo launcher always uses local memory.
3. Open [Margin](http://127.0.0.1:8660/). Wait for **Meko MCP**. An unavailable store blocks planning. No automatic fallback writes to local storage.
4. Run the example above. Restart the process after v2, reopen the page, and check that the fresh session recovers both records. Compare the v3 and v4 traces with the entries in the dedicated datapack.
5. Select **Archive & verify in Meko** only if you want to write a separate trace artifact. The planner uploads the selected decision. The auditor retrieves it and checks every byte. The displayed SHA-256 digest identifies the verified file. **Export trace** then downloads that same payload. Verification requires a JSON artifact below 1,000,000 bytes.

```sh
MEMORY_MODE=meko node server.mjs
```

Margin uses the [Meko MCP tools](https://docs.mekodata.ai/reference/mcp-server/). The adapter requests MCP version `2025-06-18` and stops before tool discovery if the server returns another version. It reads the tool schemas and rejects incompatible requests. The researcher calls `memory_add`. The planner pages through `memory_get_all` to retain corrections and conflicting evidence that might fall outside a ranked search. It checks pagination consistency, entry order and replacement links. Every response page must contain `total_pages` and a memory count in `total` or `total_memories`. The planner rejects missing or conflicting counts and any returned `page` that differs from the requested page. An empty first page with zero memories can report zero or one page. This protects an existing journal from being treated as empty. A provider that returns a consistently truncated history and count cannot be detected by these checks alone. After each write the planner rereads and compares every saved field, including the quote and scope. The optional archive uses `artifact_put` and `artifact_get`.

A timeout after sending an entry can leave its write status uncertain. Refresh and inspect the latest version before retrying. An unexpected record, missing sequence number, inconsistent page or failed response stops the planner. Check the datapack and restore a consistent record before continuing. Margin never deletes remote memories.

## Storage and verification

- The local ledger uses SQLite in `.store/margin.sqlite`. Set `DATA_DIR` to an absolute private directory to store it elsewhere. Use the same directory on restart. Stop the server before copying the directory for backup. Keep the whole directory out of public repositories and shared archives.
- An empty database can import the legacy nightly export example from `memory.json` in the same directory. The inventory example uses `demo.mjs` and the normal recording API. A downloaded trace is evidence, not an import file. The original file stays intact. New entries append to SQLite.
- The researcher and planner use deterministic rules. Their trace records the source, actor, write tool, replacement links, session and final scope. User-entered claims still require human verification.
- Run `node --test test.mjs` for the local HTTP, restart, concurrent-write, legacy, access-control and MCP transport tests. The transport test uses a local protocol fixture. A live Meko session must be verified independently.

Margin targets [ContextCon, challenge 07](https://www.hackerearth.com/lp/challenges/contextcon).
