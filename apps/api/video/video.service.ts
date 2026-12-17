import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Storage} from '../storage.js';
import {HttpError} from '../../../packages/protocol/index.js';
import {redact} from '../analysis/privacy.js';
import {VideoRepository} from './video.repository.js';
import {SupabaseVideoStorage,type VideoObjects} from './supabase-video.storage.js';
import {ReplayVideoRenderer,type VideoRenderer,type VideoPart} from './video.renderer.js';
export class VideoService {
 readonly repository:VideoRepository;private objects:VideoObjects;private renderer:VideoRenderer;private active=new Set<Promise<unknown>>();private closing=false;
 constructor(private storage:Storage,private options:{defer?:(p:Promise<unknown>)=>void;cloud?:boolean;objects?:VideoObjects;renderer?:VideoRenderer;onComplete?:(id:string)=>Promise<void>;repository?:VideoRepository;segmentMs?:number;workerPath?:string;objectPrefix?:string}={}){this.repository=options.repository??new VideoRepository(storage);this.objects=options.objects??new SupabaseVideoStorage();this.renderer=options.renderer??new ReplayVideoRenderer(storage);}
 get configured(){return !!this.options.objects||(this.objects as SupabaseVideoStorage).configured;}
 private defer(p:Promise<unknown>){const safe=p.catch(e=>console.error('Сборка видео:',redact(e instanceof Error?e.message:String(e),300)));this.active.add(safe);void safe.finally(()=>this.active.delete(safe));this.options.defer?.(safe);}
 async enqueue(id:string){if(!this.configured)return null;const s=await this.storage.session(id);if(s.endedAtMs===null)throw new HttpError(409,'Видео собирается после завершения визита');if(!s.lastSeq)return null;const job=await this.repository.enqueue(id,s.durationMs,s.lastSeq);if(job?.status!=='completed')this.schedule(id);return job;}
 schedule(id:string){if(this.configured&&!this.closing)this.defer(this.run(id));}
 async resume(){if(!this.configured||this.closing)return;for(const row of await this.repository.recoverable())this.schedule(row.session_id);}
 private async continue(id:string){if(this.closing)return;if(!this.options.cloud){this.schedule(id);return;}if(process.env.APP_ORIGIN&&process.env.AI_WORKER_SECRET)try{await fetch(process.env.APP_ORIGIN+(this.options.workerPath??'/api/internal/video/run'),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.AI_WORKER_SECRET},body:JSON.stringify({id}),signal:AbortSignal.timeout(10000)});}catch{/* Durable cron reclaims the queued job if dispatch is interrupted. */}}
 async run(id:string){const worker=randomUUID(),row=await this.repository.claim(id,worker);if(!row)return;const dir=await mkdtemp(join(tmpdir(),'replay-video-'));try{const duration=Number(row.duration_ms),from=Number(row.rendered_ms),parts:VideoPart[]=JSON.parse(row.parts_json);if(from<duration){const to=Math.min(duration,from+(this.options.segmentMs??30000)),file=join(dir,'part.mp4');const viewport=await this.renderer.render(id,from,to,Number(row.through_seq),duration,file);const path=`replays/${id}/${this.options.objectPrefix??''}parts/${parts.length}-${worker}.mp4`;await this.objects.upload(path,file);parts.push({path,fromMs:from,toMs:to});if(await this.repository.part(id,worker,to,parts,viewport.width,viewport.height))await this.continue(id);return;}
  const files:string[]=[];for(let i=0;i<parts.length;i++){const path=join(dir,i+'.mp4');await writeFile(path,await this.objects.download(parts[i].path));files.push(path);}const output=join(dir,'session.mp4');await this.renderer.join(files,output,dir);const object=`replays/${id}/${this.options.objectPrefix??''}session-${worker}.mp4`,bytes=await this.objects.upload(object,output);if(await this.repository.complete(id,worker,object,bytes)){await this.options.onComplete?.(id);await this.objects.remove(parts.map(p=>p.path)).catch(()=>{});}
 }catch(e){await this.repository.fail(id,worker,redact(e instanceof Error?e.message:String(e),700));}finally{await rm(dir,{recursive:true,force:true});}}
 async signedUrl(id:string){const row=await this.repository.raw(id);if(!row||row.status!=='completed'||!row.object_path)throw new HttpError(409,'Видео ещё не готово');return this.objects.signedUrl(row.object_path);}
 async close(){this.closing=true;await Promise.allSettled([...this.active]);}
}
