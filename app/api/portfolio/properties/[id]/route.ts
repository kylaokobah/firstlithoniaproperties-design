import {authorize} from '@/lib/server/db';
import {body,failure,json,uuid} from '@/lib/server/http';
import {portfolioError,propertyValues} from '@/lib/server/portfolio';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params;uuid(id);
 const values=propertyValues(await body(req),true);
 const {data,error}=await db.rpc('save_portfolio_property',{p_workspace:workspaceId,p_id:id,p_values:values});portfolioError(error);return json({property:data});
}catch(e){return failure(e);}}
