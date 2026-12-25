# A trace audit of 12 retail decisions

Open [Margin-Audit.html](Margin-Audit.html) locally. The report has all the evidence built in, so it needs no network access. Select a question to see what each source said, which earlier claims it replaced and what the planner proposed at that point. Expand **Inspect the recorded requests and replies** to read the underlying observations.

## Three questions to try

1. **Why was Orchard left out?** In decision 01, compare v2 with v3. The regional brief is a new source. It does not override Operations. The owner settles both claims at v4.
2. **Does a majority win?** In 09, two reports support English and French. A third supports only English. The planner still pauses. The owner's ruling is required.
3. **Can a settled decision reopen?** In 11, a venue update arrives after the programme owner’s ruling. Neither active list is safe to recommend, so the decision reopens.

## Rebuild from the observed data

From the repository root with Node.js 24, run

```sh
node examples/audit/report.mjs --check
node examples/audit/report.mjs > my-audit.html
```

The first command replays every revision with the application’s planner. It checks all 12 distinct question and case IDs, 37 confirmed entries, 37 historical reads, 12 conversation digests, the archived v4 export and the final answer keys. It also checks one stale write and the subsequent recovery. An inconsistent record stops the command. The second command performs the same checks and emits a self-contained HTML report. It uses the recorded data and starts no services.

## What was measured

The real Margin HTTP service used a dedicated Meko Cloud datapack and fictional retail inputs. The 12 files in `observed/` each retain one case’s requests, replies, timestamps, expected scope and historical reads. Replies omit the list of unrelated cases. The six SQLite exports in the parent directory illustrate one separate local example.

The first save returned HTTP 503. Meko had stored the record in a plain-text data field the client did not yet read. After a compatibility fix, a fresh read confirmed the original entry exactly once. Decision 01 preserves both observations. The service rejected an approval based on v2 with HTTP 409. We restarted Margin, read the same v3 conflict and submitted the ruling against v3. We then entered the remaining cases and read each version from Meko. A transient connection failure during testing prompted a readback before continuing. No write was repeated without checking the cloud state.

Request timings span loopback HTTP through the full Margin response and include cloud calls. They describe the requests shown, excluding setup, connection checks, interruptions before a write and separate archive and conversation checks. Margin applies deterministic rules and sends no prompts to a language model. Provider-internal token counts are unknown.

## What the files establish

- `pilot-v4.json` is the export downloaded after the app uploaded a trace and retrieved it using artifact_put and artifact_get. `verified.json` records the digest shown by the app and the byte count. The report checks both and compares the decision to the original ruling.
- A separate test export sent each version’s input and observed outcome to a named Meko conversation using conversation_add_message. It verified the full text of each pair with conversation_get. `conversations.json` holds local counts, check times and SHA-256 digests of the ordered pairs. Open **Read the conversation** to view that wording. Personal account identifiers and provider credentials are omitted.
- Meko generated 37 derivative memories alongside the 37 journal entries. Only the latter drive the planner. After verifying the derivative batch, the final cloud read reproduced all 37 outcomes once more. The saved hashes support local consistency checks. They are not a provider signature or an ongoing connection to the original account.

The browser report and verification commands run without a network connection. A key is needed only to run your own live cloud experiment. See the repository README for setup and limits.
