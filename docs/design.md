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
markdown-e2e.config.json    apps, base URLs per environment, timeouts, LLM provider, prerequisite commands
upload-files/               files that steps upload, in any directory inside the project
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
- Unquoted expectations are held to their own words too. A check may only look for text made of words the expectation (or its step) uses, and every number and capitalised word in the expectation must appear in a check. So "a welcome back message for Bob" can never be saved as a check for "Welcome back, Ada", and cannot be weakened to "Welcome back". A check that passes on absence is allowed only when the expectation speaks of absence. An expectation that says an element is disabled or enabled must have a check of that kind (see "Disabled and enabled elements"). These rules are applied when a step is interpreted and again on every replay, with no LLM.
- Credentials are named, never written out: "enter the test user's email". The LLM is given the names of the available secrets, not their values, and secret values are removed from page content before it is sent to the LLM.

## Disabled and enabled elements

An expectation can say that an element cannot be used yet, or that it now can:

```text
3. Go to the basket.
   - Expect: the button "Place order" is disabled.
4. Tick "I agree to the terms".
   - Expect: the button "Place order" is enabled.
```

- A check that an element is visible passes whether or not the element is disabled, so it is not accepted for such an expectation. The runner reads the expectation's own words, with no LLM, and requires a `disabled` or an `enabled` check to match.
- The words, outside quotes and not capitalised mid-sentence: `disabled`, `inactive`, `greyed` or `grayed` (out), `unclickable` and "cannot be clicked" mean disabled; `enabled`, `active`, `clickable` and "can be clicked" mean enabled.
- A negation directly before the word turns it round: "is not enabled", "isn't active" and "is no longer enabled" need a `disabled` check; "is not disabled" and "is no longer disabled" need an `enabled` check. `not`, `no`, `never`, `cannot`, `n't`, `neither`, `nor` and `without` negate, and only `longer`, `yet`, `still`, `now`, `currently`, `be` and `being` may stand between the negation and the word. `un-` and `non-` before a word count as `not`.
- A comma, a semicolon, `and` or `but` ends the reach of a negation, so "no error is shown, and the button is enabled" needs `enabled`. When a negation comes earlier in the same clause and is not next to the word ("is not at all enabled"), the runner does not guess: every check for that expectation is refused, and the message asks for "is enabled" or "is disabled".
- The reverse holds too: a `disabled` or `enabled` check is refused when the expectation does not say so, and it must find its element by a text the expectation quotes (or, with nothing quoted, by a number or capitalised word it states).
- Because these are ordinary words, an expectation such as "the active orders are listed" is read as a claim that something is enabled. Quote the text that must appear ("Active orders") to say it is page text.
- Disabled means what Playwright's `isDisabled` means: a native control with the `disabled` attribute, a control inside a disabled `fieldset`, or any element with `aria-disabled="true"` on itself or an ancestor. Everything else is enabled. A control that only looks grey, through styling alone, is enabled.

## Uploading a file

A step that gives the page a file names it by its path, relative to the project directory, in quotes or backticks:

```text
2. Choose the file "upload-files/orders.csv" as the orders file.
   - Expect: a message saying 3 orders were read from "orders.csv".
```

- The writer says which file and, in plain words, where it goes. No selectors.
- The file is kept in the project directory, beside the specs, so that the run is the same on every machine.
- The LLM decides which element takes the file. It does not decide which file: the runner accepts an upload only when its path is, character for character, one that the step's own text writes in quotes or backticks. This is checked when a step is interpreted and again on every replay.
- The path must stay inside the project directory. An absolute path, or one with `..`, is refused by the script schema. A path that is a link is followed, and refused when it leads outside the project directory.
- A file that is not there is an environment error (exit 3) that names the path, during discovery and during replay. It is not a failed step: the page was never given anything to judge.
- The runner never reads the file and never sends its contents to the LLM; the browser reads it. What the page shows after the upload is page content like any other, and is sent as part of the next snapshot, so a page that prints the file's rows shows them to the LLM in a later look.

## Prerequisites

A step can depend on something outside the page: a feature that must be switched on, or data that must exist. The spec says so in one section between the title and the steps, so that the runner can check it and a missing prerequisite is not mistaken for a broken step.

```markdown
---
app: shop
---

# Pay with the new checkout

## Prerequisites

- The new checkout is switched on for the test shop. `new-checkout-flag` (needed from step 3)
- The test user has at least one order. `seeded-order`

1. Sign in as the test user.
   - Expect: a welcome back message.
2. Open your orders.
   - Expect: a row that contains 1042.
3. Go to the checkout.
   - Expect: the heading "New checkout".
```

- One bullet per prerequisite: a plain sentence, one id in backticks, and optionally `(needed from step N)`. Without it the prerequisite is needed from step 1.
- An id uses letters, digits, dots, dashes and underscores. A spec has one Prerequisites section, above the first step; it ends at the next heading or the first step. A bullet with no id or two, an id listed twice, or a step number the spec does not have is a spec format error.
- The project config maps each id to commands:

  ```json
  {
    "prerequisites": {
      "new-checkout-flag": {
        "check": "./flags is-on new-checkout",
        "fix": "./flags on new-checkout"
      },
      "seeded-order": { "check": "./seed has-order" }
    },
    "prerequisiteCommandTimeoutMs": 60000
  }
  ```

  `check` exits 0 when the prerequisite holds. `fix` is optional and should make it hold. Both run through the shell in the project directory, with the shell's environment plus `MARKDOWN_E2E_ENVIRONMENT`, `MARKDOWN_E2E_APP` and `MARKDOWN_E2E_BASE_URL`, and are stopped after `prerequisiteCommandTimeoutMs` (default 60 s). A command that is stopped, or cannot be started, counts as a failed one.

- An id in a spec with no config entry is a configuration error (exit 2), found before the browser opens that spec.
- Prerequisites are never sent to the LLM and are not part of any step hash, so adding, rewording or removing one leaves the saved script as it is.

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
- Actions: `navigate` (a path on the app under test, never another site), `click`, `fill` (a literal `value` or the name of a `secret`), `select`, `check`, `uncheck`, `hover`, `press`, `upload` (a `file` path inside the project directory; see "Uploading a file").
- An `upload` is saved in one form for every page shape: the locator is the element a person would click to pick a file, and replay clicks it and gives the file to the file chooser that opens. A visible `<input type="file">` is that element itself (it appears in the accessibility snapshot as a button named by its label). When the input is hidden, the element is the button, label or drop area the page offers in its place. So the script never names a hidden input, needs no CSS selector, and does not change if the page swaps a plain input for a styled drop area with the same name. An element that opens no file chooser when clicked fails as "action failed". A page that takes files only by drag and drop, with nothing to click, is not covered.
- Checks: `visible`, `hidden`, `disabled`, `enabled`, `count`, `value`, `url`. `disabled` and `enabled` pass when exactly one visible element matches the locator and it is in that state, within the same wait as the other checks; with no match or several they fail. Each names the expectation it stands for by its position under the step, so every expectation must have at least one check.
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

Before the step that first needs a prerequisite, its `check` runs, once per spec. If it fails and the run was started with `--fix-prerequisites` and a `fix` is configured, the `fix` runs and then the `check` again. If the prerequisite still does not hold, the spec stops there as an environment error: the step and those after it are not run, and the message gives the prerequisite's sentence and id and says whether a fix is configured. When several prerequisites are needed from the same step, all of them are checked before the spec stops.

A first run with no script is discovery: every step takes path 4.

Interpreting a step (path 4) in detail:

- The LLM sees only the page as it is now. When a step has several actions and a later one needs an element that appears only after an earlier one (a new page, an opened menu), it returns the actions it can ground, asks for another look, and is shown the page again after they have run. A step gets at most six looks.
- A proposal is rejected, with the reasons sent back, when it does not fit the schema, names a secret that does not exist, uploads a file the step does not name, has an action whose locator does not match exactly one visible element, or has checks that break the rules under "Spec format" and "Disabled and enabled elements". Two rejections at the same look and the step fails as "could not be interpreted".
- Once the actions have run, the checks are evaluated with the normal wait. If one does not hold, the LLM is asked once whether a locator was wrong. Its corrected checks are accepted only if they are the same checks in the same order, each looking for at least the same words, and a check that ties several texts to one element (a row containing A and B) keeps that element's role. If the corrected checks hold, the step is saved with a note in the report; otherwise the step fails as "expectation not met" with the first failure. This exists because a model sometimes picks the wrong role for the right text; it cannot turn a false expectation into a pass by saying less.
- What is enforced without trusting the LLM: the words, numbers and quoted strings a check looks for, and that an expectation about a disabled or enabled element is saved as that kind of check and no other. What rests on the LLM following its instructions: that the kind of element and the relation between texts ("in the same row") match what the expectation means. The report notes any expectation whose saved check leaves out one of its content words.

Re-finding an element (path 5) changes one action's locator and nothing else. Checks are never re-found: a check that does not hold on replay fails.

A spec starts in a fresh browser context at the app's base URL. A step whose script entry is written to disk is written as soon as that step passes, so a later failure does not lose earlier discoveries.

Limits: two rejected proposals per look, a time limit on each LLM call, then the step fails.

Every wait has a configurable timeout, per app (`elementTimeoutMs`, default 15 s), generous enough for a slow local stack.

## Swappable interfaces

**Element finder:** given a step and the live page, return actions and durable locators.

| Finder                          | Scope at first build                                                                                                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playwright-snapshot` (default) | Full: reads Playwright's accessibility snapshot of the page                                                                                                                                                               |
| `cua-driver`                    | Not built yet; the interface is defined so that it can be added. It would attach to the same browser over the Chrome DevTools Protocol, for headed runs on macOS only, for what the snapshot misses, such as a map canvas |

Playwright always does the replay and the saving, whichever finder found the element.

**LLM provider:** given a prompt and a JSON schema, return structured output.

| Provider                | How it authenticates                                                                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-cli` (default)  | The machine's existing `claude` login. Called with all tools disabled, no MCP servers, no user or project settings, and without the project's secret variables in its environment. No `--model` is passed unless one is configured |
| `anthropic-api` (later) | `ANTHROPIC_API_KEY` in `.env.local`                                                                                                                                                                                                |
| `codex-cli` (later)     | The machine's `codex` login                                                                                                                                                                                                        |

Both are chosen in the project config, or with `--provider`, `--finder` and `--model`.

Page content reaches the prompt, so it is treated as untrusted: it is passed inside a fence with a random name, after the instructions, and the system prompt says it is data. With tools disabled, the most a hostile page can do is make the LLM propose bad actions or checks, which the runner then validates as above. Actions cannot navigate off the app under test, and a secret is not typed into a page on another origin.

## Running

```sh
markdown-e2e run specs/shop/add-to-basket.md     # headless
markdown-e2e run specs/shop --headed             # visible browser, slowed down
markdown-e2e run specs/shop --record             # video and a screenshot per step
markdown-e2e run specs/shop --no-llm             # saved script only; any gap fails
markdown-e2e run specs/shop --env staging
markdown-e2e run specs/shop --fix-prerequisites  # run a prerequisite's fix command when its check fails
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

Each spec's prerequisites are listed above its steps, in the report for people and in the JSON (`prerequisites`, with `status`, `fixAvailable` and, when a command failed, the end of its output in `detail`, with secret values removed):

| Prerequisite status | Meaning                                                                          |
| ------------------- | -------------------------------------------------------------------------------- |
| met                 | The check passed                                                                 |
| fixed               | The check failed, the fix ran, and the check then passed                         |
| not met             | The check failed, and there was no fix, it was not asked for, or it did not help |
| not checked         | The spec stopped before the step that needs it                                   |

A failed step says which kind of failure it was:

| Failure kind                               | Meaning                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| expectation not met                        | A check did not hold within the wait; the message says what was seen      |
| saved element missing                      | An action's element was not found, and was not or could not be re-found   |
| action failed                              | The element was found but the action could not be performed on it         |
| no saved script entry                      | The step has no entry and the run does not use the LLM                    |
| step could not be interpreted              | The LLM's attempts were all rejected                                      |
| saved check does not match the expectation | The script file's check no longer says what the spec says; nothing is run |
| saved upload file is not named by the step | The script file's upload names a file the step does not; nothing is run   |

A failed check says what was checked and what was seen, for example: `Checked that button "Place order" is disabled, but the element was enabled.`

When a check or an element lookup runs out of time, the runner looks at the page once more and records whether it had settled (loaded, no requests in flight, nothing marked busy, not changing) or was still changing. A settled page is a wrong page; a page still changing may only be a slow one. Both are failures with exit 1, and the report says which.

A run also ends as an environment error when the app is unreachable, the LLM provider is unavailable, a prerequisite is not met, or a file to upload is missing. That is never reported as a test failure, and a test failure is never reported as an environment error.

| Exit code | Meaning                                                                           |
| --------- | --------------------------------------------------------------------------------- |
| 0         | All steps passed, discovered or passed with changes                               |
| 1         | At least one step failed                                                          |
| 2         | Usage or configuration error, including a spec or script file that does not parse |
| 3         | Environment error                                                                 |

`--strict` makes passed with changes and discovered exit 1, for CI.

The report is printed for people and saved as JSON under `.runs/` in the project directory (or where `--report` says), with the number of LLM calls per step. `--json` prints the JSON instead.

## Credentials

Shell variables first, then `.env.local` in the project directory. A committed `template.env.local` documents every variable. Each spec that needs a signed-in user signs in as one of its steps for now; signing in once per run and reusing the session is planned and not built.

## Repository layout

```text
packages/spec-format/      markdown parser, step hash, script schema
packages/llm-provider/     provider interface; claude-cli (anthropic-api later)
packages/element-finder/   finder interface; playwright-snapshot (cua-driver later)
packages/runner/           replay, discovery, re-finding, report, command line (recording later)
packages/credentials/      secret lookup per environment and app
fixture-app/               small app the tests run against, with a switch that a command turns on and off
examples/                  example project: config, specs and upload files for the fixture app
```

TypeScript, pnpm workspaces, Playwright, oxlint, oxfmt, Vitest.

## Prior art

ambercast (MIT) was trialled against a real app before this build. Ideas taken from it: replay with no LLM, fail closed on a missing element unless resolution is allowed, try a text match before calling the LLM, and keep expectations tied to the words of the spec. Reasons for not adopting it: editing one step regenerated the whole plan and emptied its saved elements, naturally worded specs did not replay until reworded, there was no passed-with-changes result, and element finding had no interface to extend.

## Open

1. Which model the default provider uses (cost and speed against accuracy). For now no model is passed, so the `claude` command line tool's own default applies. Measured with that default on the fixture app's three example specs (eight steps): discovery took 11 or 12 calls and 64 to 77 s in total, about 5 to 7 s and $0.017 a call at list price; re-finding one element took one call. No cheaper model has been tried on the four experiments.
2. How long an action waits before its element is treated as missing. It is the full per-app wait (15 s by default), so that a slow page is not mistaken for a changed one; re-finding therefore starts only after that wait.
