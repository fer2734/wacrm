import { describe, expect, it } from "vitest";
import { firstVisibleRowIndex, nextInboxScrollAnchor } from "./inbox-scroll-anchor";

describe("stage-ordered inbox scrolling", () => {
  const before = ["a", "b", "c", "d", "e"];
  it("continues at the next contact when the visible contact moves to the top", () => {
    expect(nextInboxScrollAnchor(before, ["c", "a", "b", "d", "e"], "c", -12, "c"))
      .toEqual({ id: "d", offset: 0 });
  });
  it("keeps the first visible contact and partial row when another row moves", () => {
    expect(nextInboxScrollAnchor(before, ["d", "a", "b", "c", "e"], "b", -8, "d"))
      .toEqual({ id: "b", offset: -8 });
  });
  it("also follows the next contact when sorting with oldest dates first", () => {
    expect(nextInboxScrollAnchor(before, ["a", "b", "d", "e", "c"], "c", 0, "c"))
      .toEqual({ id: "d", offset: 0 });
  });
  it("skips rows that leave the filtered inbox", () => {
    expect(nextInboxScrollAnchor(before, ["a", "b", "e"], "c", -5, "c"))
      .toEqual({ id: "e", offset: 0 });
  });
  it("falls back to the nearest previous surviving contact at the end", () => {
    expect(nextInboxScrollAnchor(before, ["e", "a", "b", "c", "d"], "e", 0, "e"))
      .toEqual({ id: "d", offset: 0 });
  });
  it("returns no anchor if the list no longer contains any other contact", () => {
    expect(nextInboxScrollAnchor(["c"], ["c"], "c", 0, "c")).toBeNull();
  });
});

describe("first visible row search",()=>{
 it("finds an off-screen boundary in fewer than 12 measurements for 1000 rows",()=>{
  let reads=0;
  expect(firstVisibleRowIndex(1000,i=>{reads++;return i>=730;})).toBe(730);
  expect(reads).toBeLessThan(12);
 });
 it("handles top, empty and all-offscreen lists",()=>{
  expect(firstVisibleRowIndex(10,()=>true)).toBe(0);
  expect(firstVisibleRowIndex(0,()=>true)).toBe(-1);
  expect(firstVisibleRowIndex(10,()=>false)).toBe(-1);
 });
});
