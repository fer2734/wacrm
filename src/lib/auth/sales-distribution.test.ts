import {describe,it,expect} from "vitest";
import {canManageSalesDistribution} from "./sales-distribution";
const a="b16cd4cb-2330-444a-a97e-c4e11c2b104b";
const f="b64db5cb-ee07-41f0-89ca-6bd9e381bfb8";
const s="4e19cc62-ab46-449c-9235-4279c7c0d7b9";
describe("sales distribution permission",()=>{
 it("permits the two named supervisors and administrators",()=>{
  for(const id of [f,s])expect(canManageSalesDistribution("agent",a,id)).toBe(true);
  expect(canManageSalesDistribution("owner",a,"owner")).toBe(true);
  expect(canManageSalesDistribution("admin",a,"admin")).toBe(true);
 });
 it("denies other agents, viewers, cross-account and missing context",()=>{
  expect(canManageSalesDistribution("agent",a,"other")).toBe(false);
  expect(canManageSalesDistribution("viewer",a,f)).toBe(false);
  expect(canManageSalesDistribution("agent","other",f)).toBe(false);
  expect(canManageSalesDistribution("admin",null,f)).toBe(false);
 });
});
