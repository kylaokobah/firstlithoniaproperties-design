import {teamRoute} from '@/lib/server/team-route';
import {teamData} from '@/lib/server/team';
export const dynamic='force-dynamic';
export async function GET(req:Request){return teamRoute(req,teamData);}
