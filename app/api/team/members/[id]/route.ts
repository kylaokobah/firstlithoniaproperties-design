import {teamRoute} from '@/lib/server/team-route';
import {updateTeamMember} from '@/lib/server/team';
import {body} from '@/lib/server/http';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){return teamRoute(req,async p=>({member:await updateTeamMember(p,(await params).id,await body(req))}));}
