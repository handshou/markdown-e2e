# Compare expected and produced results

Add `comparisons.json` beside a session's `session.md`. The session page links to the expandable comparisons at `#comparisons`. Cases and rows with differences appear first. A match means only that the supplied checks agree.

```json
[
  {
    "title": "Cart totals",
    "evidence": "Offline calculation, build 42",
    "rows": [
      { "line": "2", "input": "2 × $4", "expected": "$8", "produced": "$8" },
      { "line": "3", "input": "3 × $5", "expected": "$15", "produced": "$10", "note": "One unit missing." }
    ]
  }
]
```

Each case needs a title, evidence label and at least one row. Use strings for every field, including line numbers. Compare like units and formats: equality is exact, including whitespace. An empty string is allowed for an empty cell. A missing observation is not a passing result. Provide an optional HTTP(S) `source` on a case or row to link to the original input or a specific line.

Publish only reviewable excerpts. For a large input include differences, representative controls and a count or total rather than embedding the whole file. Keep credentials, signed links and sensitive data out: these values become static HTML.
