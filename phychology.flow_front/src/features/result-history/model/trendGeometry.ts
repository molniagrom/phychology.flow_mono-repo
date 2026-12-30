import type {ResultTrend} from '../../../entities/result-history/model/trend.ts'
const X0=150,X1=620,Y0=20,Y1=220
export function trendGeometry(data:ResultTrend){
 const dates=data.items.map(p=>Date.parse(p.date+'T00:00:00Z'))
 const first=dates[0],last=dates.at(-1)!
 const values=data.items.flatMap(p=>p.status==='COMPLETE'?[Number(p.value)]:[])
 if(!values.length)return {points:[],segments:[],min:null,max:null,first:data.items[0].date,last:data.items.at(-1)!.date}
 const min=Math.min(...values),max=Math.max(...values)
 const x=(date:number)=>first===last?(X0+X1)/2:X0+(date-first)/(last-first)*(X1-X0)
 const y=(value:number)=>min===max?(Y0+Y1)/2:Y1-(value-min)/(max-min)*(Y1-Y0)
 const points:{id:string;x:number;y:number;value:string;date:string}[]=[],segments:{from:{x:number;y:number};to:{x:number;y:number}}[]=[]
 let previous:typeof points[number]|null=null
 data.items.forEach((p,i)=>{
  if(p.status==='INCOMPLETE'){previous=null;return}
  const next={id:p.source+':'+p.recordId,x:x(dates[i]),y:y(Number(p.value)),value:p.value,date:p.date}
  points.push(next)
  if(previous)segments.push({from:previous,to:next})
  previous=next
 })
 return {points,segments,min,max,first:data.items[0].date,last:data.items.at(-1)!.date}
}