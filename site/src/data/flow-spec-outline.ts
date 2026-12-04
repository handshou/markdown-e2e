export type FlowSpecStep = { number: number; text: string; expectations: string[] };
export type FlowSpecPrerequisite = { sentence: string; neededFromStep: number | undefined };
export type FlowSpecOutline = { steps: FlowSpecStep[]; prerequisites: FlowSpecPrerequisite[] };

const STEP_LINE = /^(\d+)[.)]\s+(.*)$/;
const EXPECTATION_LINE = /^\s+[-*+]\s+expect(?:ed)?\s*:\s*(.*)$/i;
const HEADING_LINE = /^#{1,6}\s+(.*?)\s*#*\s*$/;
const TOP_LEVEL_BULLET_LINE = /^[-*+]\s+(.*)$/;
const NEEDED_FROM_STEP = /\(\s*needed\s+from\s+step\s+(\d+)\s*\)/i;
const PREREQUISITE_ID_SPAN = /`[^`]*`\s*(?=\(\s*needed|$)/;

function readPrerequisite(bulletText: string): FlowSpecPrerequisite {
  const neededFromStep = NEEDED_FROM_STEP.exec(bulletText)?.[1];
  const withoutStep = bulletText.replace(NEEDED_FROM_STEP, "").trim();
  return {
    sentence: withoutStep.replace(PREREQUISITE_ID_SPAN, "").trim(),
    neededFromStep: neededFromStep ? Number(neededFromStep) : undefined,
  };
}

export function readFlowSpecOutline(markdown: string): FlowSpecOutline {
  const outline: FlowSpecOutline = { steps: [], prerequisites: [] };
  let inPrerequisites = false;
  for (const line of markdown.split("\n")) {
    const heading = HEADING_LINE.exec(line);
    if (heading) {
      inPrerequisites = heading[1]?.toLowerCase() === "prerequisites";
      continue;
    }
    const step = STEP_LINE.exec(line);
    if (step) {
      inPrerequisites = false;
      outline.steps.push({ number: Number(step[1]), text: step[2] ?? "", expectations: [] });
      continue;
    }
    const expectation = EXPECTATION_LINE.exec(line);
    if (expectation) {
      outline.steps.at(-1)?.expectations.push(expectation[1] ?? "");
      continue;
    }
    const bullet = TOP_LEVEL_BULLET_LINE.exec(line);
    if (bullet && inPrerequisites) outline.prerequisites.push(readPrerequisite(bullet[1] ?? ""));
  }
  return outline;
}
