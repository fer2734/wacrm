import {describe, expect, it} from "vitest";
import {eligibleManualAssignees, manualAssigneeLabel} from "./assignment-history";
import type {Profile} from "@/types";

const people = [
  {user_id:"owner", full_name:"Administrador", account_role:"owner"},
  {user_id:"admin", full_name:"Otro admin", account_role:"admin"},
  {user_id:"agent", full_name:"Ana", account_role:"agent"},
  {user_id:"viewer", full_name:"Lector", account_role:"viewer"},
] satisfies Pick<Profile, "user_id" | "full_name" | "account_role">[];

describe("manual CRM assignment", ()=>{
  it("allows administrators and advisors but not viewers",()=>{
    expect(eligibleManualAssignees(people,true,"owner").map(p=>p.user_id)).toEqual(["owner","admin","agent"]);
  });
  it("allows an authorized transferring advisor to choose an administrator, not themselves",()=>{
    expect(eligibleManualAssignees(people,false,"agent").map(p=>p.user_id)).toEqual(["owner","admin"]);
  });
  it("labels administrative targets explicitly and preserves advisor names",()=>{
    expect(manualAssigneeLabel(people[0])).toBe("ADMINISTRADOR");
    expect(manualAssigneeLabel(people[1])).toBe("ADMINISTRADOR · Otro admin");
    expect(manualAssigneeLabel(people[2])).toBe("Ana");
    expect(manualAssigneeLabel(null)).toBe("Asesor asignado");
  });
});
