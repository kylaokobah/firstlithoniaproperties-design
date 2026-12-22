import { Pool, types } from "pg";
import { DatabaseClient } from "../lib/server/postgres-query";
import { postgresDateText } from "../lib/server/postgres-values";
import { createCommunicationScheduleHandler, prepareDueCommunicationDrafts } from "../lib/server/communication-schedule";
import { postgresPoolConfig } from "../lib/server/postgres-config";

let pool: Pool | undefined;
function databasePool() {
  if (pool) return pool;
  const connectionString=process.env.COHOST_DATABASE_URL;
  if (!connectionString) throw new Error("Communication database is not configured");
  pool=new Pool({...postgresPoolConfig("drafts"),types:{getTypeParser(oid,format){if(format!=="binary"&&[1082,1114,1184].includes(oid))return (value:string)=>postgresDateText(oid,value);if(format!=="binary"&&oid===1700)return Number;return types.getTypeParser(oid,format);}}});
  pool.on("error",()=>console.error("Communication schedule database connection closed; next execution will reconnect."));
  return pool;
}
export const POST=createCommunicationScheduleHandler({run:()=>prepareDueCommunicationDrafts(new DatabaseClient((sql,values)=>databasePool().query(sql,values)))});
