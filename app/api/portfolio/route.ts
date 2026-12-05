import {authorize} from '@/lib/server/db';
import {failure,json} from '@/lib/server/http';
import {portfolioRows} from '@/lib/server/portfolio';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{
 const {db,workspaceId}=await authorize(req);
 const [properties,services,obligations]=await Promise.all([portfolioRows(db,workspaceId,'properties'),portfolioRows(db,workspaceId,'property_services'),portfolioRows(db,workspaceId,'property_obligations')]);
 return json({properties,services,obligations});
}catch(e){return failure(e);}}
