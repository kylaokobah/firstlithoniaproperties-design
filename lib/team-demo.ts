import { checkpointSchedule, initialTeamTasks, threeMonthEnd, trainingSchedule } from "./team-plan";
import type { TeamData } from "./team-types";

export function createTeamDemo(properties: { id: string; name: string }[]): TeamData {
  const start = "2027-01-28", now = "2027-01-28T12:00:00.000Z", planId = "demo-team-plan";
  return {
    role: "owner", properties, members: [], images: [],
    plan: { id: planId, start_date: start, end_date: threeMonthEnd(start), version: 1, created_at: now, updated_at: now },
    tasks: initialTeamTasks(start).map((task, i) => ({ id: `demo-team-task-${i}`, title: task.title, description: task.description, property_id: properties.find(p => p.name.toLowerCase() === task.property_name?.toLowerCase())?.id ?? null, assigned_to: task.assigned_to, due_date: task.due_date, status: task.status, version: 1, created_at: now, updated_at: now })),
    sessions: trainingSchedule(start).map((row, i) => ({ ...row, id: `demo-team-session-${i}`, plan_id: planId, evidence: "", status: "pending", version: 1, updated_at: now })),
    checkpoints: checkpointSchedule(start).map((row, i) => ({ ...row, id: `demo-team-checkpoint-${i}`, plan_id: planId, evidence: "", coordinator_notes: "", score: null, assessment_notes: "", next_actions: "", result: "pending", assessed_at: null, version: 1, updated_at: now })),
  };
}
