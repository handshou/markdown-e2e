# markdown-e2e: design

Status: agreed for a first build, 2026-12-02.

## Goal

A teammate writes a user flow in markdown. The runner plays it against a web app, headless for speed or headed to show the flow, and reports which steps still work.

## Principles

- **Specs are written by people, in natural wording.** A spec that a non-engineer writes must replay without being reworded to suit the runner.
- **The LLM finds elements; it never decides the outcome.** It may change how an element is found, never what is expected. A false expectation is a failed test.
- **Replay uses no LLM.** Saved elements and saved checks are deterministic and run through Playwright.
- **Healing is per step.** One missing element costs one step's interpretation, and the rest of the script replays as saved.
- **A healed step is visible.** It reports as passed with changes, with the old and new element.

## Projects

The runner is a command-line tool. It runs against a project directory, which holds everything specific to the apps under test:

```text
markdown-e2e.config.json    apps, base URLs per environment, timeouts, LLM provider
.env.local                  credentials, never committed
specs/<app>/<flow>.md             written by people
specs/<app>/<flow>.script.json    written by the runner, committed
```

This repository holds the runner and a small fixture app with example specs. Specs for real products live in their own project directories.

## Spec format

```markdown
---
app: shop
---

# Add a product to the basket

1. Open the product list and click "Blue mug".
   - Expect: the heading "Blue mug".
2. Click "Add to basket".
   - Expect: the basket shows 1 item.
   - Expect: a row that contains "Blue mug" and "£8.00".
```

- The top-level numbered items are the steps. Bullets beneath a step that begin `Expect:` are its expected outcomes.
- The file is parsed without the LLM. Each step has a hash of its own text and expectations.
- Quoted text is literal: the runner checks that every quoted string in an expectation appears in the saved check for it.
- Unquoted expectations are held to their own words too. A check may only look for text made of words the expectation (or its step) uses, and every number and capitalised word in the expectation must appear in a check. So "a welcome back message for Bob" can never be saved as a check for "Welcome back, Ada", and cannot be weakened to "Welcome back". A check that passes on absence is allowed only when the expectation speaks of absence. These rules are applied when a step is interpreted and again on every replay, with no LLM.
- Credentials are named, never written out: "enter the test user's email". The LLM is given the names of the available secrets, not their values, and secret values are removed from page content before it is sent to the LLM.

## Script format

One file per spec, with one entry per step, keyed by the step's hash:

```json
{
  "schemaVersion": 1,
  "steps": [
    {
      "stepHash": "9f2c0a41d3b7e685",
      "stepText": "Click \"Add to basket\".",
      "actions": [{ "kind": "click", "locator": { "role": "button", "name": "Add to basket" } }],
      "checks": [
        {
          "kind": "visible",
          "expectation": 1,
          "locator": { "role": "status", "name": "1 item", "nameMatch": "contains" }
        }
      ]
    }
  ]
}
```

- Locators are role and accessible name first, then test id, then visible text. No CSS paths or XPath; the schema rejects unknown fields.
- A locator may match on part of a name (`nameMatch: "contains"`), may be narrowed by contained text (`containing`), and may be scoped to an enclosing element (`within`). A table row is saved as "the row containing Blue mug and £8.00", not as all of its cells joined together.
- Actions: `navigate` (a path on the app under test, never another site), `click`, `fill` (a literal `value` or the name of a `secret`), `select`, `check`, `uncheck`, `hover`, `press`.
- Checks: `visible`, `hidden`, `count`, `value`, `url`. Each names the expectation it stands for by its position under the step, so every expectation must have at least one check.
- `stepText` is there for people reading the file and its diffs; only `stepHash` is used for matching.
- The hash covers the step's text and expectations with whitespace collapsed, so re-wrapping a line does not change it. Editing a step's words changes its hash, so only that step is rediscovered. Entries for unchanged steps are kept as they are.
- The file may be formatted by hand; it is validated by schema, not by checksum.

## How a run works

1. Parse the spec into steps.
2. For each step, look for a saved entry with the step's hash.
3. **Entry found:** replay its actions and checks with Playwright. No LLM.
4. **No entry:** interpret the step. The LLM receives the step text, its expectations and the page's accessibility snapshot, and returns actions and checks. The runner validates them, executes them and saves the entry.
5. **Saved element missing on replay:** re-find that element only. First try a plain match on the text the step quotes; call the LLM only if that fails. Save the fix and mark the step passed with changes.
6. Continue with the next step from the saved script.

A first run with no script is discovery: every step takes path 4.

Limits: two interpretation attempts per step, with a time limit on each, then the step fails. A check that does not hold is never re-interpreted; it fails.

Every wait has a configurable timeout, per app, with a default generous enough for a slow local stack.

## Swappable interfaces

**Element finder:** given a step and the live page, return actions and durable locators.

| Finder                          | Scope at first build                                                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playwright-snapshot` (default) | Full: reads Playwright's accessibility snapshot of the page                                                                                                                                         |
| `cua-driver`                    | Light scaffold: attaches to the same browser over the Chrome DevTools Protocol and implements the interface. Headed runs on macOS only. Intended for what the snapshot misses, such as a map canvas |

Playwright always does the replay and the saving, whichever finder found the element.

**LLM provider:** given a prompt and a JSON schema, return structured output.

| Provider               | How it authenticates                                                  |
| ---------------------- | --------------------------------------------------------------------- |
| `claude-cli` (default) | The machine's existing `claude` login. Called with all tools disabled |
| `anthropic-api`        | `ANTHROPIC_API_KEY` in `.env.local`                                   |
| `codex-cli` (later)    | The machine's `codex` login                                           |

Both are chosen in the project config, or with `--provider` and `--finder`.

## Running

```sh
markdown-e2e run specs/shop/add-to-basket.md     # headless
markdown-e2e run specs/shop --headed             # visible browser, slowed down
markdown-e2e run specs/shop --record             # video and a screenshot per step
markdown-e2e run specs/shop --no-llm             # saved script only; any gap fails
markdown-e2e run specs/shop --env staging
```

The runner does not start the app. It fails fast, as an environment error, if the base URL does not answer.

## Demo recording

`--record` works headless or headed. Each step shows:

- the markdown step text as a caption,
- an outline on the element being used or checked,
- a drawn mouse cursor that moves to the element, with a ripple on click and a distinct mark for right-click.

Menus the page draws itself are recorded like any other element. The browser's native right-click menu is drawn by the operating system and cannot appear in a headless recording.

## Report

| Step status         | Meaning                                                                |
| ------------------- | ---------------------------------------------------------------------- |
| passed              | Replayed from the saved script                                         |
| discovered          | Interpreted for the first time and saved                               |
| passed with changes | A saved element was re-found; old and new shown                        |
| failed              | See the failure kinds below                                            |
| not run             | An earlier step of the same spec failed, so this one was not attempted |

A spec stops at its first failed step; the next spec still runs.

A failed step says which kind of failure it was:

| Failure kind                               | Meaning                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| expectation not met                        | A check did not hold within the wait                                      |
| saved element missing                      | An action's element was not found, and was not or could not be re-found   |
| action failed                              | The element was found but the action could not be performed on it         |
| no saved script entry                      | The step has no entry and the run does not use the LLM                    |
| step could not be interpreted              | The LLM's attempts were all rejected                                      |
| saved check does not match the expectation | The script file's check no longer says what the spec says; nothing is run |

When a check or an element lookup runs out of time, the runner looks at the page once more and records whether it had settled (loaded, no requests in flight, nothing marked busy, not changing) or was still changing. A settled page is a wrong page; a page still changing may only be a slow one. Both are failures with exit 1, and the report says which.

A run also ends as an environment error when the app is unreachable or the LLM provider is unavailable. That is never reported as a test failure, and a test failure is never reported as an environment error.

| Exit code | Meaning                                                                           |
| --------- | --------------------------------------------------------------------------------- |
| 0         | All steps passed, discovered or passed with changes                               |
| 1         | At least one step failed                                                          |
| 2         | Usage or configuration error, including a spec or script file that does not parse |
| 3         | Environment error                                                                 |

`--strict` makes passed with changes and discovered exit 1, for CI.

The report is printed for people and saved as JSON under `.runs/` in the project directory (or where `--report` says), with the number of LLM calls per step. `--json` prints the JSON instead.

## Credentials

Shell variables first, then `.env.local` in the project directory. A committed `template.env.local` documents every variable. Sign-in happens once per run and the session is reused by the specs that need it.

## Repository layout

```text
packages/spec-format/      markdown parser, step hash, script schema
packages/llm-provider/     provider interface; claude-cli, anthropic-api
packages/element-finder/   finder interface; playwright-snapshot, cua-driver scaffold
packages/runner/           replay, heal loop, recording, report, command line
packages/credentials/      secret lookup per environment and app
fixture-app/               small static app the tests run against
examples/                  example project: config and specs for the fixture app
```

TypeScript, pnpm workspaces, Playwright, oxlint, oxfmt, Vitest.

## Prior art

ambercast (MIT) was trialled against a real app before this build. Ideas taken from it: replay with no LLM, fail closed on a missing element unless resolution is allowed, try a text match before calling the LLM, and keep expectations tied to the words of the spec. Reasons for not adopting it: editing one step regenerated the whole plan and emptied its saved elements, naturally worded specs did not replay until reworded, there was no passed-with-changes result, and element finding had no interface to extend.

## Open

1. Which model the default provider uses (cost and speed against accuracy).
