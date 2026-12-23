import {teamRoute} from '@/lib/server/team-route';
import {setupTeam} from '@/lib/server/team';
import {body} from '@/lib/server/http';
export async function POST(req:Request){return teamRoute(req,async p=>setupTeam(p,await body(req)));}
