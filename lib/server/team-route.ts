import {failure,json} from './http';
import {teamError,teamPrincipal,type TeamPrincipal} from './team';
export async function teamRoute(req:Request,fn:(p:TeamPrincipal)=>Promise<unknown>,status=200){try{return json(await fn(await teamPrincipal(req)),status);}catch(error){try{teamError(error);}catch(safe){return failure(safe);}}}
