import {teamPrincipal,teamError} from '@/lib/server/team';
import {downloadTaskImage} from '@/lib/server/team-images';
import {failure} from '@/lib/server/http';
export const dynamic='force-dynamic';
export async function GET(req:Request,{params}:{params:Promise<{id:string;image_id:string}>}){try{const p=await teamPrincipal(req),{id,image_id}=await params;return await downloadTaskImage(p,id,image_id);}catch(error){try{teamError(error);}catch(safe){return failure(safe);}}}
