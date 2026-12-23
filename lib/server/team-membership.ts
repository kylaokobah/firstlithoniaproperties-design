import 'server-only';
import {getDataPool} from './postgres';
/** Login never creates approval or silently binds an account to an invitation. */
export async function coordinatorFor(identity:{userId:string;email:string}) {
 const row=(await getDataPool().query<{id:string;workspace_id:string;name:string}>(
  'select id,workspace_id,name from public.team_members where user_id=$1 and email=$2 and active=true',
  [identity.userId,identity.email.toLowerCase()])).rows[0];
 return row?{workspaceId:row.workspace_id,userId:identity.userId,email:identity.email.toLowerCase(),name:row.name,memberId:row.id,role:'coordinator' as const}:null;
}
