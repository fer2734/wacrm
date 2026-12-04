import {describe,it,expect} from "vitest";
import {matchesSalesFilters} from "./sales-filters";
describe("sales filters",()=>{
 it("combines stage and assignee",()=>{
  expect(matchesSalesFilters("warm","a","warm","a")).toBe(true);
  expect(matchesSalesFilters("warm","b","warm","a")).toBe(false);
  expect(matchesSalesFilters("cold","a","warm","a")).toBe(false);
 });
 it("supports unassigned and no stage separately",()=>{
  expect(matchesSalesFilters(null,null,"none","none")).toBe(true);
  expect(matchesSalesFilters("warm",null,"none","none")).toBe(false);
  expect(matchesSalesFilters(null,"a","none","all")).toBe(true);
 });
 it("does not restrict default filters",()=>expect(matchesSalesFilters("warm","a","all","all")).toBe(true));
});
