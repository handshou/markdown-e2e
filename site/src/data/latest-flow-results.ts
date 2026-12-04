import { getCollection } from "astro:content";
import { readSessionFlowResults, type SessionFlowResult } from "./session-flow-results.ts";

export type LatestFlowResult = SessionFlowResult & {
  sessionId: string;
  sessionTitle: string;
  sessionDate: Date;
};

export async function readLatestResultOfEachFlow(): Promise<Map<string, LatestFlowResult>> {
  const sessions = await getCollection("sessions");
  const oldestFirst = sessions.toSorted(
    (a, b) => a.data.startDate.getTime() - b.data.startDate.getTime(),
  );
  const latest = new Map<string, LatestFlowResult>();
  for (const session of oldestFirst) {
    for (const result of await readSessionFlowResults(session.id)) {
      latest.set(`${result.app}/${result.flow}`, {
        ...result,
        sessionId: session.id,
        sessionTitle: session.data.title,
        sessionDate: session.data.endDate ?? session.data.startDate,
      });
    }
  }
  return latest;
}
