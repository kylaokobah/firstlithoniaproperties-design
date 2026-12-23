import {teamRoute} from '@/lib/server/team-route';
import {updateTrainingSession} from '@/lib/server/team';
import {body} from '@/lib/server/http';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){return teamRoute(req,async p=>({session:await updateTrainingSession(p,(await params).id,await body(req))}));}
