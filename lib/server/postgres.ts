import "server-only";
import { Pool, types } from "pg";
import { DatabaseClient } from "./postgres-query";
import { HttpError } from "./http";
import { postgresDateText } from "./postgres-values";
export { DatabaseClient } from "./postgres-query";

let dataPool: Pool | undefined;
let client: DatabaseClient | undefined;
export function getDataPool(): Pool {
  if (dataPool) return dataPool;
  const connectionString = process.env.COHOST_DATABASE_URL;
  if (!connectionString) throw new HttpError(503, "Live storage is not configured. Connect the property database to finish setup.");
  dataPool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 10000,
    types: {
      getTypeParser(oid, format) {
        // Keep local dates and the full microsecond concurrency token; auth uses a separate pool.
        if (format !== "binary" && [1082, 1114, 1184].includes(oid)) return (value: string) => postgresDateText(oid, value);
        if (format !== "binary" && oid === 1700) return (value: string) => Number(value);
        return types.getTypeParser(oid, format);
      },
    },
  });
  // pg removes a disconnected idle client itself; handle its event so a transient
  // provider/network interruption does not become an unhandled process error.
  dataPool.on("error", () => {
    console.error("CoHost idle database connection closed; the next request will reconnect.");
  });
  return dataPool;
}
export function adminData(): DatabaseClient {
  return client ??= new DatabaseClient((sql, values) => getDataPool().query(sql, values));
}
