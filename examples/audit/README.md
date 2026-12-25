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

The first command replays every revision with the application’s planner. It checks all 12 distinct question and case IDs, 37 recorded write results, 37 historical reads and the final answer keys. It also checks one stale write and the subsequent recovery. An inconsistent record stops the command. The second command performs the same checks and emits a self-contained HTML report. It uses the recorded data and starts no services.

## What was measured

The observations came from a new, isolated SQLite journal running the real Margin HTTP service. Sources, quotes and scopes are fictional inputs. Every JSON file includes the case label, the expected final scope, the requests and replies for this case, and a second read of every revision. The unrelated list of cases was removed from replies. The three branches of this exercise are ready, on hold and resolved after a hold. A later claim can reopen a resolved decision.

The collector wrote the first three records of decision 01 and attempted a ruling based on v2. The service refused the stale request with HTTP 409. The remaining cases were entered in the same journal. After a restart, the collector read the same v3 conflict, recorded the owner’s reviewed ruling against v3 and replayed all 37 revisions. Each HTTP duration measures the time from starting a loopback request to receiving its response body. Timestamps and durations describe this particular run.

The synthetic fixture data and human approval examples are supplied by the exercise. A decision here is the planner's scope recommendation or hold. There is no real-world order, model call, cloud traffic or statement about live Meko performance. The 12 audit cases are separate from the six earlier exports in the parent directory. They must not be counted together as 18 decisions.
