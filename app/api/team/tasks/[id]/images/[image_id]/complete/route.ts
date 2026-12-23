import {teamRoute} from '@/lib/server/team-route';
import {completeTaskImage} from '@/lib/server/team-images';
export async function POST(req:Request,{params}:{params:Promise<{id:string;image_id:string}>}){return teamRoute(req,async p=>{const {id,image_id}=await params;return {image:await completeTaskImage(p,id,image_id)};});}
