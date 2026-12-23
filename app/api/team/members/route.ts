import {teamRoute} from '@/lib/server/team-route';
import {createTeamMember} from '@/lib/server/team';
import {body} from '@/lib/server/http';
export async function POST(req:Request){return teamRoute(req,async p=>createTeamMember(p,await body(req)),201);}
