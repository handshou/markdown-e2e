# markdown-e2e

End-to-end browser tests written as markdown.

A person writes a user flow as numbered steps, each saying what to do and what should be seen. The first run uses an LLM to find the page elements for each step and saves them beside the spec. Later runs replay the saved elements with Playwright and no LLM. When a saved element has gone missing, the LLM re-finds that one step, the run continues, and the step is reported as passed with changes.

Status: design agreed, runner under construction. The design is in [docs/design.md](docs/design.md).
