import {teamRoute} from '@/lib/server/team-route';
import {updateTeamPlan} from '@/lib/server/team';
import {body} from '@/lib/server/http';
export async function PATCH(req:Request){return teamRoute(req,async p=>({plan:await updateTeamPlan(p,await body(req))}));}
