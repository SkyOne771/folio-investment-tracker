import {sessionDay} from './intraday.js';
const DAY=86400000;
export const BENCHMARK_SYMBOL='^GSPC';
// S&P 500 price index: distributions are excluded, unlike a total-return index.
// https://fred.stlouisfed.org/series/SP500
export function dailyBenchmark(dates,series,fxRows,base){
 const prices=[...(series?.currency==='USD'&&!series.stale?series.history||[]:[])].sort((a,b)=>a.date.localeCompare(b.date));
 const rates=fxRows.filter(r=>r.base===base&&r.quote==='USD'&&r.rate>0).sort((a,b)=>a.date.localeCompare(b.date));let pi=0,ri=0,price=null,rate=null;
 return [...dates].sort().map(date=>{while(pi<prices.length&&prices[pi].date<=date)price=prices[pi++];while(ri<rates.length&&rates[ri].date<=date)rate=rates[ri++];const close=price&&Date.parse(date)-Date.parse(price.date)<=7*DAY&&price.close>0?price.close:null,multiplier=base==='USD'?1:rate&&Date.parse(date)-Date.parse(rate.date)<=7*DAY?1/rate.rate:null;return {date,time:Date.parse(date),level:close!==null&&multiplier!==null?close*multiplier:null};});
}
export function minuteBenchmark(points,feed){
 if(!points.length)return {points:[],baseline:null};const day=sessionDay(points.at(-1).time),rows=(feed?.currency==='USD'&&!feed.stale?feed.points||[]:[]).filter(p=>p.close>0&&Number.isFinite(p.time)).sort((a,b)=>a.time-b.time),current=rows.filter(p=>sessionDay(p.time)===day),lastEarlier=rows.filter(p=>sessionDay(p.time)<day).at(-1);
 const baseline=current.length?feed.previousClose:lastEarlier&&Date.parse(day)-Date.parse(sessionDay(lastEarlier.time))<=7*DAY?lastEarlier.close:null;
 if(!(baseline>0))return {baseline:null,points:points.map(p=>({date:p.date,time:p.time,level:null}))};let index=0,level=baseline;
 return {baseline,points:points.map(p=>{while(index<current.length&&Math.floor(current[index].time/60000)*60000<=p.time)level=current[index++].close;return {date:p.date,time:p.time,level};})};
}
export function rebasedBenchmark(portfolio,indexPoints,metric,options={}){
 const index=new Map(indexPoints.map(p=>[p.time??Date.parse(p.date),p.level]));
 const first=portfolio.find(p=>Number.isFinite(p[metric])&&p.value>0&&index.get(p.time??Date.parse(p.date))>0);
 if(!first||metric==='paid')return {points:[],anchor:null};
 const capital=options.capital??first.value,offset=options.offset??first[metric],baseline=options.baseline??index.get(first.time??Date.parse(first.date));
 if(!(capital>0)||!(baseline>0)||!Number.isFinite(offset))return {points:[],anchor:null};
 const anchorTime=first.time??Date.parse(first.date);return {anchor:first.date,points:portfolio.map(p=>{const time=p.time??Date.parse(p.date),level=index.get(time),change=time>=anchorTime&&level>0?(level/baseline-1):null;return {...p,benchmark:change===null?null:offset+capital*change,benchmarkReturn:change===null?null:change*100};})};
}
export function benchmarkReturns(points,baseline){const first=baseline??points.find(p=>p.level>0)?.level;return points.map(p=>({...p,returnPct:first>0&&p.level>0?(p.level/first-1)*100:null}));}
export function seriesSegments(points,key){const segments=[];let segment=[];for(const p of points){if(Number.isFinite(p[key]))segment.push(p);else if(segment.length){segments.push(segment);segment=[];}}if(segment.length)segments.push(segment);return segments;}
// Daily flow-adjusted approximation: infer net cash entering/leaving securities
// from the value change less recorded profit. Assume new capital arrives before
// that day's return. Missing valuations break the chain; never bridge a gap.
export function portfolioComparison(portfolio,indexPoints){
 const levels=new Map(indexPoints.map(p=>[p.date,p.level]));let segment=[],wealth=1,previous=null,base=null;
 for(const p of portfolio){const level=levels.get(p.date);if(!Number.isFinite(p.value)||!Number.isFinite(p.gain)||!(level>0)){segment=[];previous=null;continue;}
  if(!previous){if(!(p.value>0))continue;wealth=1;base=level;segment=[{...p,portfolioPct:0,indexPct:0}];previous=p;continue;}
  const profit=p.gain-previous.gain,flow=p.value-previous.value-profit,capital=previous.value+Math.max(0,flow);
  if(!(capital>0)||1+profit/capital<0){segment=[];previous=null;continue;}
  wealth*=1+profit/capital;segment.push({...p,portfolioPct:(wealth-1)*100,indexPct:(level/base-1)*100});previous=p;
 }
 return segment;
}
export function zeroBasedIntraday(points,indexPoints){
 const baseline=points.find(p=>p.value>0)?.value,index=new Map(indexPoints.map(p=>[p.time,p.level])),firstLevel=points.length?index.get(points[0].time):null;
 return points.map(p=>({...p,returnPct:baseline>0&&Number.isFinite(p.value)?(p.value/baseline-1)*100:null,benchmarkReturn:firstLevel>0&&index.get(p.time)>0?(index.get(p.time)/firstLevel-1)*100:null}));
}

// Replay the same daily net securities flows into fractional benchmark units.
// Withdrawals sell units first. Any shortfall stays as negative cash until repaid.
// Missing execution data breaks the simulation.
export function cashFlowBenchmark(points,indexPoints){
 const levels=new Map(indexPoints.map(point=>[point.date,point.level]));
 let units=0,shortfall=0,broken=false;
 return points.map(point=>{
  const level=levels.get(point.date),flow=point.netFlow;
  if(!Number.isFinite(flow)||(flow!==0&&!(level>0)))broken=true;
  if(!broken&&flow!==0){
   const available=units*level+flow-shortfall;
   units=Math.max(0,available)/level;
   shortfall=Math.max(0,-available);
  }
  return broken||!(level>0)?null:units*level-shortfall;
 });
}
