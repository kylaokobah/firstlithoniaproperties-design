import test from "node:test";
import assert from "node:assert/strict";
import { coordinatorRequestAllowed } from "../lib/coordinator-access";
import { loadWorkspaceAccess } from "../lib/access";
import { demoState } from "../lib/demo";
test("coordinator access loads operational data only after a verified coordinator role", async () => {
  const calls: string[] = [];
  const state = demoState();
  const result = await loadWorkspaceAccess(async path => {
    calls.push(path);
    return path === "/api/access" ? {role:"coordinator",email:"coordinator@example.invalid"} : state;
  });
  assert.equal(result.role,"coordinator");
  assert.equal(result.state,state);
  assert.deepEqual(calls,["/api/access","/api/state"]);
});
test("coordinator permissions preserve account administration and owner decisions", () => {
  for (const [method,path] of [
    ["POST","/api/inspections/inspectors"],
    ["PATCH","/api/inspections/inspectors/member"],
    ["POST","/api/inspections/inspectors/member/setup-link"],
    ["POST","/api/portfolio/insurance/reviews/review/acknowledge"],
    ["PATCH","/api/communications/settings"],
    ["PATCH","/api/communications/knowledge/property"],
    ["PATCH","/api/utilities/reminders"],
    ["POST","/api/auth/admin/create-user"],
    ["GET","/api/unrecognized"],
  ]) assert.equal(coordinatorRequestAllowed(method,path),false,`${method} ${path}`);
  for (const [method,path] of [
    ["GET","/api/state"],["POST","/api/reservations"],["POST","/api/operations/cleanings"],
    ["PATCH","/api/utilities/invoices/invoice"],["POST","/api/monthly-cash-reports"],
    ["GET","/api/inspections"],["PATCH","/api/inspections/job"],["GET","/api/communications/settings"],
  ]) assert.equal(coordinatorRequestAllowed(method,path),true,`${method} ${path}`);
});
test("encoded dynamic route names retain the owner-only authorization boundary", () => {
  for (const path of [
    "/api/communications/%6bnowledge/property",
    "/api/communications/%73ettings",
    "/api/communications/%6Bnowledge/property",
    "/api/inspections/%69nspectors/member/setup-link",
    "/api/portfolio/insurance/reviews/review/%61cknowledge",
    "/api/communications/settings%2fanything",
    "/api/communications/settings%5canything",
    "/api/communications/%256bnowledge/property",
    "/api/communications/%zz",
  ]) assert.equal(coordinatorRequestAllowed("PATCH",path),false,path);
  assert.equal(coordinatorRequestAllowed("PATCH","/api/utilities/%69nvoices/invoice"),true);
});
