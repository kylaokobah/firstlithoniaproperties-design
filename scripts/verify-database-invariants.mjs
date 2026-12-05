/** Integration checks in a disposable schema. Requires the migration administrator. */
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { loadMigrations } from "./migration-tools.mjs";

const connectionString = process.env.DATABASE_URL_UNPOOLED;
if (!connectionString) throw new Error("Set DATABASE_URL_UNPOOLED for the isolated database checks.");
const schema = `cohost_smoke_${randomBytes(8).toString("hex")}`;
const control = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 15000 });
const pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 15000, options: `-c search_path=${schema},public` });
control.on("error", () => {});
pool.on("error", () => {});
const completed = [];
const query = (sql, values = []) => pool.query(sql, values);
const call = async (name, args) => {
  assert.match(name, /^[a-z_]+$/);
  const placeholders = args.map((_, index) => `$${index + 1}`).join(",");
  const { rows } = await query(`SELECT to_jsonb(${schema}.${name}(${placeholders})) AS value`, args);
  return rows[0].value;
};
const rejects = (promise, pattern) => assert.rejects(promise, (error) => pattern.test(error.message));
try {
  const { rows: extensions } = await control.query("SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='pgcrypto') AS ready");
  assert.equal(extensions[0].ready, true, "Apply the real schema migrations before running isolated checks");
  await control.query(`CREATE SCHEMA ${schema}`);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const migrations = await loadMigrations(fileURLToPath(new URL("../database/migrations/", import.meta.url)));
    // Exclude permission/schedule DDL, which targets global runtime configuration.
    for (const migration of migrations.filter((item) => Number(item.name.slice(0, 3)) <= 5 || /^(008|009|010)_/.test(item.name))) {
      const isolatedSql = migration.sql
        .replace(/create extension if not exists pgcrypto;/gi, "")
        .replace(/\bpublic\./g, `${schema}.`)
        .replace(/set search_path=pg_catalog,public,pg_temp/g, `set search_path=pg_catalog,${schema},public,pg_temp`);
      await client.query(isolatedSql);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }

  const owner = randomUUID(), inspector = randomUUID(), otherInspector = randomUUID(), unverified = randomUUID();
  const domain = `${randomBytes(6).toString("hex")}.example`;
  for (const [id, label, verified] of [[owner, "owner", true], [inspector, "inspector", true], [otherInspector, "other", true], [unverified, "unverified", false]])
    await query(`INSERT INTO ${schema}.auth_users(id,name,email,"emailVerified") VALUES($1,$2,$3,$4)`, [id, label, `${label}@${domain}`, verified]);
  const workspace = await call("bootstrap_owner_workspace", [owner]);
  const { rows: properties } = await query(`SELECT id,name FROM ${schema}.properties WHERE workspace_id=$1`, [workspace]);
  const lawton = properties.find((property) => property.name === "Lawton").id;
  const { rows: units } = await query(`SELECT id FROM ${schema}.units WHERE property_id=$1 ORDER BY name`, [lawton]);
  const room1 = units[0].id, room2 = units[1].id;
  const booking = (unit, start = "2030-01-10", end = "2030-01-13", channel = "direct") =>
    call("create_reservation", [workspace, lawton, unit, "Isolated test", start, end, channel, ""]);

  const race = await Promise.allSettled([booking(room1), booking(null)]);
  assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
  const loser = race.find((result) => result.status === "rejected");
  assert.match(loser.reason.message, /CONFLICT:/);
  completed.push("concurrent whole-property/room booking permits one winner");
  await query(`DELETE FROM ${schema}.reservations WHERE workspace_id=$1`, [workspace]);
  await Promise.all([booking(room1), booking(room2)]);
  await rejects(booking(null), /CONFLICT:/);
  await rejects(booking(room1), /CONFLICT:/);
  await booking(room1, "2030-01-13", "2030-01-15");
  completed.push("separate rooms can overlap; whole-property and same-room overlaps fail; adjacent stays succeed");

  const feed = await call("create_calendar_feed", [workspace, lawton, room1, "airbnb", "Isolated calendar", "https://www.airbnb.com/calendar/ical/test.ics"]);
  await rejects(booking(room2, "2030-02-01", "2030-02-03"), /STALE_CALENDAR:/);
  await booking(null, "2030-02-01", "2030-02-03", "owner");
  completed.push("stale calendars block direct bookings while allowing owner blocks");
  const lease = randomUUID(), replacement = randomUUID();
  assert.equal(await call("acquire_feed_sync", [feed.id, lease, feed.url]), true);
  assert.equal(await call("acquire_feed_sync", [feed.id, replacement, feed.url]), false);
  await rejects(call("apply_feed_snapshot", [feed.id, JSON.stringify([]), replacement]), /lease expired or replaced/);
  await query(`SELECT ${schema}.fail_feed_sync($1,$2,$3)`, [feed.id, replacement, "Stale worker"]);
  const { rows: leases } = await query(`SELECT sync_lease_token,error FROM ${schema}.feeds WHERE id=$1`, [feed.id]);
  assert.equal(leases[0].sync_lease_token, lease);
  assert.equal(leases[0].error, null);
  await call("apply_feed_snapshot", [feed.id, JSON.stringify([{ uid: "isolated-event", start: "2030-03-01", end: "2030-03-03", cancelled: false }]), lease]);
  for (const expected of ["confirmed", "cancelled"]) {
    const next = randomUUID();
    assert.equal(await call("acquire_feed_sync", [feed.id, next, feed.url]), true);
    await call("apply_feed_snapshot", [feed.id, JSON.stringify([]), next]);
    const { rows } = await query(`SELECT status FROM ${schema}.reservations WHERE feed_id=$1 AND external_uid=$2`, [feed.id, "isolated-event"]);
    assert.equal(rows[0].status, expected);
  }
  completed.push("leases reject stale workers and disappeared events require two successful snapshots");

  const wholeFeed = await call("create_calendar_feed", [workspace, lawton, null, "airbnb", "Isolated whole-property calendar", "https://www.airbnb.com/calendar/ical/whole-test.ics"]);
  const wholeEvents = [
    { uid: "whole-event-1", start: "2030-06-01", end: "2030-06-03", cancelled: false },
    { uid: "whole-event-2", start: "2030-06-10", end: "2030-06-12", cancelled: false },
  ];
  const importEvents = async (calendar, events) => {
    const token = randomUUID();
    assert.equal(await call("acquire_feed_sync", [calendar.id, token, calendar.url]), true);
    return call("apply_feed_snapshot", [calendar.id, JSON.stringify(events), token]);
  };
  await importEvents(wholeFeed, wholeEvents);
  await importEvents(feed, [{ uid: "room-event", start: "2030-06-15", end: "2030-06-17", cancelled: false }]);
  await query(`UPDATE ${schema}.reservations SET guest_name='Preserved calendar label',notes='Preserved source notes' WHERE feed_id=$1`, [wholeFeed.id]);
  const allRows = async () => (await query(`SELECT * FROM ${schema}.reservations WHERE workspace_id=$1 ORDER BY id`, [workspace])).rows;
  const beforeArchive = await allRows();
  await rejects(call("archive_calendar_feed", [randomUUID(), wholeFeed.id, false]), /CALENDAR_NOT_FOUND:/);
  assert.deepEqual(await allRows(), beforeArchive, "A different workspace cannot alter a connection or its reservations");
  const inFlightLease = randomUUID();
  assert.equal(await call("acquire_feed_sync", [wholeFeed.id, inFlightLease, wholeFeed.url]), true);
  const concurrentArchive = await Promise.allSettled([
    call("apply_feed_snapshot", [wholeFeed.id, JSON.stringify(wholeEvents), inFlightLease]),
    call("archive_calendar_feed", [workspace, wholeFeed.id, false]),
  ]);
  assert.equal(concurrentArchive[1].status, "fulfilled");
  const archived = concurrentArchive[1].value;
  assert.equal(archived.released_reservations, 2);
  assert.equal(archived.enabled, false);
  assert.ok(archived.archived_at);
  const afterArchive = await allRows();
  assert.deepEqual(afterArchive.filter((row) => row.feed_id !== wholeFeed.id), beforeArchive.filter((row) => row.feed_id !== wholeFeed.id), "Room, direct and owner records must stay unchanged");
  const originalEvidence = beforeArchive.filter((row) => row.feed_id === wholeFeed.id).map(({ status, updated_at, ...row }) => row);
  assert.deepEqual(afterArchive.filter((row) => row.feed_id === wholeFeed.id).map(({ status, updated_at, ...row }) => row), originalEvidence, "Removing availability must preserve source identity, guest labels and notes");
  assert.ok(afterArchive.filter((row) => row.feed_id === wholeFeed.id).every((row) => row.status === "cancelled"));
  const repeatedArchive = await call("archive_calendar_feed", [workspace, wholeFeed.id, false]);
  assert.equal(repeatedArchive.archived_at, archived.archived_at);
  assert.equal(repeatedArchive.released_reservations, 0);
  assert.equal(await call("acquire_feed_sync", [wholeFeed.id, randomUUID(), wholeFeed.url]), false);
  await rejects(call("apply_feed_snapshot", [wholeFeed.id, JSON.stringify(wholeEvents), inFlightLease]), /Feed not found|disabled|lease expired/);
  const { rows: archivedFeeds } = await query(`SELECT sync_lease_token,sync_lease_until FROM ${schema}.feeds WHERE id=$1`, [wholeFeed.id]);
  assert.equal(archivedFeeds[0].sync_lease_token, null);
  assert.equal(archivedFeeds[0].sync_lease_until, null);
  const reopenedRoomStay = await booking(room2, "2030-06-01", "2030-06-03");
  assert.equal(reopenedRoomStay.status, "confirmed", "Removing the whole-property feed releases its room availability");
  const restored = await call("archive_calendar_feed", [workspace, wholeFeed.id, true]);
  assert.equal(restored.archived_at, null);
  assert.equal(restored.enabled, false);
  assert.ok((await allRows()).filter((row) => row.feed_id === wholeFeed.id).every((row) => row.status === "cancelled"), "Restore cannot silently revive removed blocks");
  const { rows: restoredFeeds } = await query(`SELECT last_success_at,error FROM ${schema}.feeds WHERE id=$1`, [wholeFeed.id]);
  assert.equal(restoredFeeds[0].last_success_at, null);
  assert.equal(restoredFeeds[0].error, null);
  await query(`UPDATE ${schema}.reservations SET status='cancelled' WHERE id=$1`, [reopenedRoomStay.id]);
  await query(`UPDATE ${schema}.feeds SET enabled=true WHERE id=$1`, [wholeFeed.id]);
  assert.equal((await call("archive_calendar_feed", [workspace, wholeFeed.id, true])).enabled, true, "A repeat restore cannot re-pause an already resumed connection");
  await importEvents(wholeFeed, wholeEvents);
  assert.ok((await allRows()).filter((row) => row.feed_id === wholeFeed.id).every((row) => row.status === "confirmed"), "Only a fresh resumed import may restore the source's current blocks");
  completed.push("calendar removal is scoped, reversible and race-safe; preserves history and room calendars; restore waits for a fresh import");

  for (const [id, label] of [[inspector, "inspector"], [otherInspector, "other"], [unverified, "unverified"]])
    await query(`INSERT INTO ${schema}.inspector_members(workspace_id,email,name) VALUES($1,$2,$3)`, [workspace, `${label}@${domain}`, label]);
  const member = await call("bind_inspector", [inspector, `inspector@${domain}`]);
  await call("bind_inspector", [otherInspector, `other@${domain}`]);
  await rejects(call("bind_inspector", [unverified, `unverified@${domain}`]), /Confirm the inspector email/);
  await rejects(call("bootstrap_owner_workspace", [inspector]), /Inspector cannot create/);
  completed.push("only verified approved inspectors bind; inspector accounts cannot bootstrap owner workspaces");
  const { rows: cleanings } = await query(`INSERT INTO ${schema}.cleaning_visits(workspace_id,property_id,cleaner_name,service_date,start_time,end_time)
    VALUES($1,$2,'Test cleaner','2030-04-01','09:00','10:00') RETURNING id`, [workspace, lawton]);
  const cleaning = cleanings[0].id;
  const checklist = [{ id: "bed", label: "Bed is ready", section: "Bedroom", required: true }];
  const answers = [{ item_id: "bed", result: "pass", notes: "" }];
  const { rows: jobs } = await query(`INSERT INTO ${schema}.property_inspections(workspace_id,property_id,inspector_id,cleaning_visit_id,property_name,inspector_name,scheduled_date,start_time,checklist)
    VALUES($1,$2,$3,$4,'Lawton','Inspector','2030-04-01','11:00',$5::jsonb) RETURNING id`, [workspace, lawton, member.id, cleaning, JSON.stringify(checklist)]);
  const job = jobs[0].id;
  const save = (actor, responses = answers) => call("save_inspection_checklist", [job, actor, JSON.stringify(responses), ""]);
  const submit = (responses = answers) => call("submit_inspection", [job, inspector, JSON.stringify(responses), ""]);
  await rejects(save(otherInspector), /not assigned/);
  await save(inspector);
  await rejects(submit(), /linked cleaning must be marked completed/);
  await query(`UPDATE ${schema}.cleaning_visits SET status='completed',completed_date=service_date WHERE id=$1`, [cleaning]);
  await rejects(submit(), /Upload your completed checklist/);
  completed.push("unassigned inspectors cannot edit; submissions require completed cleaning and evidence");
  const addFile = async (createdAt) => {
    const id = randomUUID();
    await query(`INSERT INTO ${schema}.inspection_files(id,inspection_id,name,mime_type,size,object_path,uploaded_by${createdAt ? ",created_at" : ""})
      VALUES($1,$2,'checklist.pdf','application/pdf',10,$3,$4${createdAt ? ",$5" : ""})`, [id, job, `${schema}/${id}.pdf`, inspector, ...(createdAt ? [createdAt] : [])]);
    return id;
  };
  const evidence = await addFile();
  await rejects(call("finalize_inspection_file", [evidence, otherInspector]), /not assigned/);
  await call("finalize_inspection_file", [evidence, inspector]);
  await rejects(submit([]), /required/);
  assert.equal((await submit()).status, "submitted");
  await rejects(query(`UPDATE ${schema}.inspection_submissions SET inspector_notes='Rewrite' WHERE inspection_id=$1`, [job]), /immutable/);
  await rejects(query(`UPDATE ${schema}.inspection_files SET object_path='replacement.pdf' WHERE id=$1`, [evidence]), /immutable/);
  completed.push("required answers and assigned uploads are enforced; submissions and evidence are immutable");
  await call("review_inspection", [workspace, job, "needs_revisit", "Check again"]);
  await rejects(submit(), /Upload your completed checklist/);
  const oldPending = await addFile("2000-01-01T00:00:00Z");
  await call("finalize_inspection_file", [oldPending, inspector]);
  await rejects(submit(), /Upload your completed checklist/);
  const fresh = await addFile();
  await call("finalize_inspection_file", [fresh, inspector]);
  assert.equal((await submit()).status, "submitted");
  assert.equal((await call("review_inspection", [workspace, job, "approved", "Ready"])).status, "approved");
  await rejects(save(inspector), /read-only/);
  completed.push("revisits require newly created and uploaded evidence; approved inspections remain read-only");

  const { rows: uploadJobs } = await query(`INSERT INTO ${schema}.property_inspections(workspace_id,property_id,inspector_id,property_name,inspector_name,scheduled_date,start_time,checklist)
    VALUES($1,$2,$3,'Lawton','Inspector','2030-05-01','11:00',$4::jsonb) RETURNING id`, [workspace, lawton, member.id, JSON.stringify(checklist)]);
  const uploadJob = uploadJobs[0].id;
  const reserve = (actor = inspector) => call("reserve_inspection_file", [uploadJob, actor, randomUUID(), "checklist.pdf", "application/pdf", 10]);
  await rejects(reserve(otherInspector), /not assigned/);
  await query(`UPDATE ${schema}.inspector_members SET active=false WHERE id=$1`, [member.id]);
  await rejects(reserve(), /not assigned/);
  await query(`UPDATE ${schema}.inspector_members SET active=true WHERE id=$1`, [member.id]);
  await query(`UPDATE ${schema}.property_inspections SET status='cancelled' WHERE id=$1`, [uploadJob]);
  await rejects(reserve(), /read-only/);
  await query(`UPDATE ${schema}.property_inspections SET status='scheduled' WHERE id=$1`, [uploadJob]);
  await query(`INSERT INTO ${schema}.inspection_files(id,inspection_id,name,mime_type,size,object_path,uploaded_by)
    SELECT gen_random_uuid(),$1,'checklist.pdf','application/pdf',10,$3||'/prefill-'||n::text||'.pdf',$2
    FROM generate_series(1,99) AS n`, [uploadJob, inspector, `${workspace}/${uploadJob}`]);
  const uploadRace = await Promise.allSettled(Array.from({ length: 4 }, () => reserve()));
  const reserved = uploadRace.filter((result) => result.status === "fulfilled");
  assert.equal(reserved.length, 1, "Exactly one concurrent request may reserve the final upload slot");
  for (const result of uploadRace.filter((result) => result.status === "rejected"))
    assert.match(result.reason.message, /INSPECTION_CONFLICT:.*upload limit/);
  const { rows: fileCounts } = await query(`SELECT count(*)::int AS count FROM ${schema}.inspection_files WHERE inspection_id=$1`, [uploadJob]);
  assert.equal(fileCounts[0].count, 100);
  const finalFile = reserved[0].value;
  assert.equal(finalFile.status, "pending");
  assert.equal(finalFile.uploaded_by, inspector);
  assert.equal(finalFile.object_path, `${workspace}/${uploadJob}/${finalFile.id}.pdf`);
  await rejects(reserve(), /upload limit/);
  completed.push("upload reservation checks active assignment/state and concurrent requests cannot exceed 100 files");

  // New room inventory is tested on its own property; existing booking and
  // inspection fixtures above are never renamed or expanded by these checks.
  const roomProperty = await call("save_portfolio_property", [workspace, null, JSON.stringify({
    name: "Isolated room setup", bedrooms: 2, bathrooms: 1, rental_type: "furnished",
  })]);
  const nonRental = await call("save_portfolio_property", [workspace, null, JSON.stringify({
    name: "Isolated unfurnished asset", bedrooms: 2, bathrooms: 1, rental_type: "unfurnished",
  })]);
  const firstRoom = randomUUID(), secondRoom = randomUUID();
  const roomPlan = [{ id: firstRoom, name: "  East bedroom  " }, { id: secondRoom, name: "West bedroom" }];
  const saveRooms = (propertyId, updates, rooms, scope = workspace) =>
    call("save_property_rooms", [scope, propertyId, JSON.stringify(updates), JSON.stringify(rooms)]);
  const propertySettings = async () => (await query(`SELECT name,location,shared FROM ${schema}.properties WHERE id=$1`, [roomProperty.id])).rows[0];
  const savedRooms = async () => (await query(`SELECT id,property_id,name FROM ${schema}.units WHERE property_id=$1 ORDER BY id`, [roomProperty.id])).rows;
  const roomFailure = /room|property|workspace|furnished|30|limit/i;
  const initialSettings = await propertySettings();
  await rejects(saveRooms(roomProperty.id, { shared: true }, roomPlan, randomUUID()), roomFailure);
  await rejects(saveRooms(nonRental.id, { shared: true }, roomPlan), roomFailure);
  await rejects(saveRooms(roomProperty.id, { shared: true }, []), roomFailure);
  await rejects(saveRooms(roomProperty.id, { name: "Must roll back" }, roomPlan), roomFailure);
  assert.deepEqual(await propertySettings(), initialSettings);
  assert.equal((await savedRooms()).length, 0);

  const configured = await saveRooms(roomProperty.id, { shared: true, name: "Isolated named rooms" }, roomPlan);
  assert.equal(configured.property.id, roomProperty.id);
  assert.equal(configured.property.shared, true);
  assert.equal(configured.units.length, 2);
  assert.deepEqual(new Set(configured.units.map((unit) => unit.name)), new Set(["East bedroom", "West bedroom"]));
  const firstSaved = await savedRooms();
  await saveRooms(roomProperty.id, { shared: true, name: "Isolated named rooms" }, roomPlan);
  assert.deepEqual(await savedRooms(), firstSaved, "Repeating stable room IDs must not add duplicate inventory");
  await saveRooms(roomProperty.id, {}, [{ id: firstRoom, name: "North bedroom" }]);
  assert.equal((await savedRooms()).length, 2, "Omitting an existing room must never delete it");
  assert.equal((await savedRooms()).find((unit) => unit.id === secondRoom).name, "West bedroom");
  await call("create_reservation", [workspace, roomProperty.id, null, "Isolated whole-property block", "2035-02-01", "2035-02-03", "owner", ""]);
  const laterRoom = randomUUID();
  await saveRooms(roomProperty.id, {}, [{ id: laterRoom, name: "Spare bedroom" }]);
  await rejects(call("create_reservation", [workspace, roomProperty.id, laterRoom, "Isolated newly added room", "2035-02-01", "2035-02-03", "direct", ""]), /CONFLICT:/);
  completed.push("room setup is scoped and furnished-only; atomic enable/add, stable-ID retry and omitted-room preservation work");

  const stableSettings = await propertySettings(), stableUnits = await savedRooms();
  const foreignRoomBefore = (await query(`SELECT * FROM ${schema}.units WHERE id=$1`, [room1])).rows[0];
  const rejectedRoomPlans = [
    [{ id: firstRoom, name: "WEST BEDROOM" }],
    [{ id: firstRoom, name: " Same name " }, { id: secondRoom, name: "same NAME" }],
    [{ id: firstRoom, name: "Valid first value" }, { id: firstRoom, name: "Repeated identity" }],
    [{ id: randomUUID(), name: " " }],
    [{ id: randomUUID(), name: "x".repeat(81) }],
    [{ id: room1, name: "A foreign room cannot move" }],
  ];
  for (const plan of rejectedRoomPlans) {
    await rejects(saveRooms(roomProperty.id, { name: "Must roll back", location: "Must roll back" }, plan), roomFailure);
    assert.deepEqual(await propertySettings(), stableSettings, "A room failure must roll back the property settings too");
    assert.deepEqual(await savedRooms(), stableUnits, "Invalid names or identities must not partially change inventory");
  }
  assert.deepEqual((await query(`SELECT * FROM ${schema}.units WHERE id=$1`, [room1])).rows[0], foreignRoomBefore);
  await saveRooms(roomProperty.id, {}, [{ id: firstRoom, name: "West bedroom" }, { id: secondRoom, name: "North bedroom" }]);
  assert.equal((await savedRooms()).find((unit) => unit.id === firstRoom).name, "West bedroom");
  assert.equal((await savedRooms()).find((unit) => unit.id === secondRoom).name, "North bedroom");
  const renameRace = await Promise.allSettled([
    call("rename_property_room", [workspace, firstRoom, "Concurrent common room"]),
    call("rename_property_room", [workspace, secondRoom, "CONCURRENT COMMON ROOM"]),
  ]);
  assert.equal(renameRace.filter((result) => result.status === "fulfilled").length, 1, "Legacy room rename calls must share case-insensitive name protection");
  assert.match(renameRace.find((result) => result.status === "rejected").reason.message, roomFailure);
  assert.equal(new Set((await savedRooms()).map((unit) => unit.name.toLowerCase())).size, 3);
  await rejects(call("rename_property_room", [randomUUID(), firstRoom, "Foreign rename"]), roomFailure);
  completed.push("invalid or duplicate room names and foreign identities roll back all settings and inventory together");

  const additions = Array.from({ length: 26 }, (_, index) => ({ id: randomUUID(), name: `Capacity room ${index + 4}` }));
  await saveRooms(roomProperty.id, {}, additions);
  assert.equal((await savedRooms()).length, 29);
  const roomRace = await Promise.allSettled(Array.from({ length: 4 }, (_, index) =>
    saveRooms(roomProperty.id, {}, [{ id: randomUUID(), name: `Final slot attempt ${index + 1}` }]),
  ));
  assert.equal(roomRace.filter((result) => result.status === "fulfilled").length, 1, "Only one concurrent save may consume the final room slot");
  for (const result of roomRace.filter((result) => result.status === "rejected")) assert.match(result.reason.message, roomFailure);
  assert.equal((await savedRooms()).length, 30);
  await rejects(saveRooms(roomProperty.id, {}, [{ id: randomUUID(), name: "Room beyond capacity" }]), roomFailure);
  assert.equal((await savedRooms()).length, 30);
  completed.push("concurrent room additions serialize and cannot exceed thirty bookable rooms");
  console.log(JSON.stringify({ passed: completed.length, checks: completed, isolated_schema: true, production_records_touched: false }, null, 2));
} catch (error) {
  console.error("Isolated database invariant check failed.", { name: error?.name, code: error?.code, completed });
  process.exitCode = 1;
} finally {
  await pool.end();
  try { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
  catch { console.error("Disposable database schema cleanup failed; remove the isolated cohost_smoke schema with the migration administrator."); process.exitCode = 1; }
  await control.end();
}
