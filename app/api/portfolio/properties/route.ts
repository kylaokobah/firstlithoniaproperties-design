import {authorize} from '@/lib/server/db';
import {body,failure,json} from '@/lib/server/http';
import {portfolioError,propertyValues} from '@/lib/server/portfolio';
export async function POST(req:Request){try{
 const {db,workspaceId}=await authorize(req),values=propertyValues(await body(req));
 const {data,error}=await db.rpc('save_portfolio_property',{p_workspace:workspaceId,p_id:null,p_values:values});portfolioError(error);return json({property:data},201);
}catch(e){return failure(e);}}
