import {teamRoute} from '@/lib/server/team-route';
import {reserveTaskImage} from '@/lib/server/team-images';
import {body} from '@/lib/server/http';
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){return teamRoute(req,async p=>reserveTaskImage(p,(await params).id,await body(req)),201);}
