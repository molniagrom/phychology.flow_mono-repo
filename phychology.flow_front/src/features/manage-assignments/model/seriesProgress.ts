// A list can predate an extension. All previously planned slots must have been submitted.
export function compatiblePlan(previousTotal:number, current:{total:number;completed:number}){
  return current.total===previousTotal || (current.total>previousTotal && current.completed>=previousTotal)
}
