import { handleSchedule } from "@vercel/schedules";
import type { DatabaseClient } from "./postgres-query";

export async function prepareDueCommunicationDrafts(db: DatabaseClient) {
  const { data, error } = await db.from("communication_settings").select("workspace_id,cadence").order("id").limit(101);
  if (error || !data || data.length > 100) throw new Error("Communication schedule could not load its bounded workspace list");
  let workspaces = 0, prepared = 0;
  for (const settings of data) {
    if (!settings.cadence?.active) continue;
    const result = await db.rpc("communications_action", { p_workspace: settings.workspace_id, p_action: "prepare", p_input: {} });
    if (result.error) throw new Error("Communication draft preparation failed");
    workspaces++; prepared += Number(result.data?.prepared_count || 0);
  }
  return { workspaces, prepared };
}
export function createCommunicationScheduleHandler({run,environment=()=>process.env.VERCEL_ENV}:{run:()=>Promise<{workspaces:number;prepared:number}>;environment?:()=>string|undefined}) {
  return handleSchedule(async metadata => {
    if (metadata.name !== "communication-drafts" || metadata.namespace !== "default" || metadata.source !== "static") throw new Error("Unexpected communication schedule dispatch");
    if (environment() !== "production") return;
    // Preparation is idempotent in PostgreSQL; there is no mail transport or AI call here.
    const result = await run();
    console.info("Communication drafts prepared", { ...result,executionId:metadata.executionId });
  });
}
