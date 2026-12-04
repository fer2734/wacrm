/** Sales filters are independent of WhatsApp reply status. */
export function matchesSalesFilters(stageId:string|null|undefined, assigneeId:string|null|undefined, stageFilter:string, assigneeFilter:string):boolean {
 const stageMatches=stageFilter==="all" || (stageFilter==="none" ? !stageId : stageId===stageFilter);
 const assigneeMatches=assigneeFilter==="all" || (assigneeFilter==="none" ? !assigneeId : assigneeId===assigneeFilter);
 return stageMatches&&assigneeMatches;
}
