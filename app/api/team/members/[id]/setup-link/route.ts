import {teamRoute} from '@/lib/server/team-route';
import {teamMemberSetup} from '@/lib/server/team';
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){return teamRoute(req,async p=>teamMemberSetup(p,(await params).id));}
