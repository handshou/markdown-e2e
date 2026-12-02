# markdown-e2e

End-to-end browser tests written as markdown.

A person writes a user flow as numbered steps, each saying what to do and what should be seen. What the flow needs from outside the page, such as a feature being switched on, is listed as prerequisites that the runner checks with commands from the project config. The first run uses an LLM to find the page elements for each step and saves them beside the spec. Later runs replay the saved elements with Playwright and no LLM. When a saved element has gone missing, the LLM re-finds that one step, the run continues, and the step is reported as passed with changes.

Status: a first working version. Discovery, replay and re-finding one missing element work against the fixture app in this repository. Recording, other LLM providers and a second element finder are not built. The design is in [docs/design.md](docs/design.md).

## Try it

Needs Node 24, pnpm, and the `claude` command line tool signed in (only for runs that use the LLM).

```sh
pnpm install
pnpm exec playwright install chromium
cp examples/template.env.local examples/.env.local
pnpm fixture                                             # serves the made-up shop on http://127.0.0.1:4610
pnpm markdown-e2e run examples/specs --no-llm --fix-prerequisites   # replay the saved scripts, no LLM
pnpm markdown-e2e run examples/specs/shop/sign-in.md --headed
```

The example specs are in `examples/specs/shop/`. Each `.md` file was written by hand; the `.script.json` beside it was written by the runner. Delete a script file, or change the wording of a step, and run without `--no-llm` to see it discovered again.

`gift-wrap-the-basket.md` has a prerequisite: the shop's gift wrap option must be switched on, which the fixture shop reads from a file. `--fix-prerequisites` switches it on. To see a run stop on it as an environment error (exit 3) instead of a failed step:

```sh
node fixture-app/fixture-shop-switch.ts gift-wrap off
pnpm markdown-e2e run examples/specs/shop/gift-wrap-the-basket.md --no-llm
```

`import-orders.md` uploads two made-up CSV files from `examples/upload-files/`, one through a plain file input and one through a drop area that opens the file chooser. A step names the file by its path inside the project directory, in quotes or backticks:

```markdown
2. Choose the file "upload-files/orders.csv" as the orders file.
   - Expect: a message saying 3 orders were read from "orders.csv".
```

The runner uploads only a file the step names, only from inside the project directory, and stops with an environment error (exit 3) when the file is missing.

## Develop

```sh
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
```

## Licence

MIT.
