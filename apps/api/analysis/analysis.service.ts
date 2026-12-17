import {randomUUID} from 'node:crypto';
import type {Storage} from '../storage.js';
import type {SessionAnalysis,CustomerJourney} from '../../../packages/protocol/analysis.js';
import {HttpError} from '../../../packages/protocol/index.js';
import {AnalysisRepository} from './analysis.repository.js';
import {SessionContextBuilder,type SessionContext} from './session-context.builder.js';
import {OpenAIProvider,PROMPT_VERSION,type LLMProvider} from './incident-analysis.agent.js';
import {TelegramNotifier} from './telegram.notifier.js';
import {IncidentScreenshotService} from './incident-screenshot.service.js';
import {parseAnalysis} from './analysis.schema.js';
import {redact} from './privacy.js';
const rank={info:0,low:1,medium:2,high:3,critical:4};
export function mergeReports(context:SessionContext,reports:SessionAnalysis[]):SessionAnalysis{
 const incidents=[...new Map(reports.flatMap(r=>r.incidents).map(i=>[i.technicalDetails.requestId??[i.category,...i.evidence.map(e=>e.seq)].join(':'),i])).values()].sort((a,b)=>a.startedAtMs-b.startedAtMs);
 const userJourney=[...new Map(reports.flatMap(r=>r.userJourney).map(s=>[[s.tMs,...s.eventSeqs].join(':'),s])).values()].sort((a,b)=>a.tMs-b.tMs);
 const overallSeverity=incidents.reduce((s,i)=>rank[i.severity]>rank[s]?i.severity:s,'info' as SessionAnalysis['overallSeverity']);return parseAnalysis({cjm:mergeJourneys(reports),sessionId:context.sessionId,title:(reports.find(r=>r.incidents.some(i=>i.severity===overallSeverity))??reports.at(-1))?.title,shortDescription:(reports.find(r=>r.incidents.some(i=>i.severity===overallSeverity))??reports.at(-1))?.shortDescription,summary:reports.map((r,i)=>reports.length===1?r.summary:`Интервал ${i+1}. ${r.summary}`).join('\n\n').slice(0,6000),overallSeverity,userJourney,incidents,statistics:{...context.statistics,detectedIncidents:incidents.length},recommendations:[...new Set(reports.flatMap(r=>r.recommendations))],limitations:[...new Set([...context.limitations,...reports.flatMap(r=>r.limitations)])]});
}
export function mergeJourneys(reports:SessionAnalysis[]):CustomerJourney|undefined{
 const journeys=reports.flatMap((r,i)=>r.cjm?[{journey:r.cjm,index:i}]:[]);if(!journeys.length)return undefined;if(journeys.length===1)return journeys[0].journey;
 const steps:CustomerJourney['steps']=[],connections:CustomerJourney['connections']=[];const seen=new Map<string,string>();let previous:string|undefined;
 for(const {journey,index} of journeys){const ids=new Map<string,string>();let first:string|undefined,last:string|undefined;for(const step of journey.steps){const key=[...step.evidenceSeqs].sort((a,b)=>a-b).join(',');let id=seen.get(key);if(!id){id='p'+index+'_'+step.id;seen.set(key,id);steps.push({...step,id});}ids.set(step.id,id);first??=id;last=id;}for(const edge of journey.connections){const source=ids.get(edge.source)!,target=ids.get(edge.target)!;if(source!==target)connections.push({...edge,source,target});}if(previous&&first&&previous!==first)connections.push({source:previous,target:first,label:'Продолжение визита'});previous=last;}
 return {version:1,goal:journeys[0].journey.goal,outcome:journeys.at(-1)!.journey.outcome,steps:steps.sort((a,b)=>a.startMs-b.startMs),connections:[...new Map(connections.map(e=>[e.source+':'+e.target,e])).values()]};
}
export class AnalysisService{
 readonly repository:AnalysisRepository;readonly notifier:TelegramNotifier;private provider:LLMProvider;private active=new Set<Promise<unknown>>();private closing=false;
 constructor(private storage:Storage,private options:{provider?:LLMProvider;notifier?:TelegramNotifier;defer?:(promise:Promise<unknown>)=>void;cloud?:boolean;budgetMs?:number;onComplete?:(id:string)=>void}={}){this.repository=new AnalysisRepository(storage);this.provider=options.provider??new OpenAIProvider();this.notifier=options.notifier??new TelegramNotifier(this.repository,undefined,undefined,new IncidentScreenshotService(storage));}
 flushNotifications(){this.defer(this.notifier.flush());}
 get configured(){return !!this.options.provider||!!process.env.AI_API_KEY;}
 settings(){return {enabled:this.configured,model:process.env.AI_MODEL??'openai/gpt-6-luna',baseUrl:process.env.AI_BASE_URL??'https://api.timeweb.ai/v1',reasoningEffort:process.env.AI_REASONING_EFFORT??'low',timeoutMs:Number(process.env.AI_TIMEOUT_MS??120000),maxOutputTokens:Number(process.env.AI_MAX_OUTPUT_TOKENS??8000),contextChars:Number(process.env.AI_CONTEXT_CHARS??32000),promptVersion:PROMPT_VERSION,automaticOnEnd:true};}
 private defer(promise:Promise<unknown>){const safe=promise.catch(e=>console.error('Фоновый анализ:',redact(e instanceof Error?e.message:String(e),500)));this.active.add(safe);void safe.finally(()=>this.active.delete(safe));this.options.defer?.(safe);}
 async enqueue(sessionId:string,force=false){if(!this.configured)throw new HttpError(503,'Серверный ключ ИИ ещё не настроен');const s=await this.storage.session(sessionId);if(!s.lastSeq)throw new HttpError(409,'В сессии ещё нет событий для анализа');const result=await this.repository.enqueue(sessionId,s.lastSeq,this.settings().model,PROMPT_VERSION,force);if(result.job.status==='queued'||result.job.status==='running')this.schedule(result.job.id);return result.job;}
 schedule(id:string){if(this.closing||!this.configured)return;this.defer(this.run(id));}
 async resume(){if(this.closing)return;for(const job of await this.repository.recoverableJobs())this.schedule(job.id);this.defer(this.notifier.flush());}
 async run(id:string){const worker=randomUUID();let row=await this.repository.claim(id,worker);if(!row)return;const deadline=Date.now()+(this.options.budgetMs??180000);try{
  let context:SessionContext;if(row.context_json)context=JSON.parse(row.context_json);else{context=await new SessionContextBuilder(this.storage,Math.max(8000,Math.min(64000,this.settings().contextChars))).build(row.session_id,Number(row.analyzed_through_seq));await this.repository.savePlan(id,worker,context,context.parts.length);}
  let reports:SessionAnalysis[]=JSON.parse(row.parts_json);const initialIndex=reports.length;for(let index=reports.length;index<context.parts.length;index++){
   if(this.closing)return;if(deadline-Date.now()<Math.min(this.settings().timeoutMs,120000)+5000&&index>initialIndex){await this.repository.yieldJob(id,worker);await this.continue(id);return;}
   const started=Date.now();context.parts[index].existingGroups=await this.repository.groups();const result=await this.provider.analyze(context.parts[index],{timeoutMs:Math.min(this.settings().timeoutMs,Math.max(1000,deadline-Date.now()-2000))});const saved=await this.repository.savePart(id,worker,index,result.report,result.inputTokens,result.outputTokens,Date.now()-started);if(!saved)return;reports.push(result.report);
  }
  const result=mergeReports(context,reports);const completed=await this.repository.complete(id,worker,result,context.startedAtMs);if(completed){this.options.onComplete?.(context.sessionId);await this.notifier.flush();}
 }catch(e){await this.repository.fail(id,worker,redact(e instanceof Error?e.message:String(e),1000));}}
 private async continue(id:string){
  if(this.options.cloud){
   const origin=process.env.APP_ORIGIN,secret=process.env.AI_WORKER_SECRET;
   if(origin&&secret){try{await fetch(origin+'/api/internal/analysis/run',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify({id}),signal:AbortSignal.timeout(10000)});}catch{/* The persisted queued job remains recoverable. */}}
  }else if(!this.closing)this.schedule(id);
 }
 async close(){this.closing=true;await Promise.allSettled([...this.active]);}
}
