import {afterEach,describe,expect,it,vi} from "vitest";
import {readTimeoutSignal} from "./read-timeout";
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
describe("Safari compatible read deadline",()=>{
 it("works without static AbortSignal methods",()=>{
  vi.useFakeTimers();vi.spyOn(AbortSignal,"timeout").mockImplementation(()=>{throw Error("unsupported")});vi.spyOn(AbortSignal,"any").mockImplementation(()=>{throw Error("unsupported")});
  const signal=readTimeoutSignal(20000);expect(signal.aborted).toBe(false);
  vi.advanceTimersByTime(20000);expect(signal.aborted).toBe(true);expect(signal.reason.name).toBe("TimeoutError");
 });
 it("propagates cancellation and releases the timer",()=>{
  vi.useFakeTimers();const controller=new AbortController();const signal=readTimeoutSignal(20000,controller.signal);
  controller.abort();expect(signal.aborted).toBe(true);expect(vi.getTimerCount()).toBe(0);
 });
 it("handles already cancelled requests",()=>{
  vi.useFakeTimers();const controller=new AbortController();controller.abort();
  expect(readTimeoutSignal(20000,controller.signal).aborted).toBe(true);expect(vi.getTimerCount()).toBe(0);
 });
});
