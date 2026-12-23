import {teamRoute} from '@/lib/server/team-route';
import {createTeamTask} from '@/lib/server/team';
import {body} from '@/lib/server/http';
export async function POST(req:Request){return teamRoute(req,async p=>({task:await createTeamTask(p,await body(req))}),201);}
