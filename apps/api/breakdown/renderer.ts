import {chromium as playwright} from 'playwright-core';
import chromium from '@sparticuz/chromium';
import {readFileSync} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {ReplayVideoRenderer,encoder,type VideoRenderer} from '../video/video.renderer.js';
import type {Storage} from '../storage.js';
import type {VideoObjects} from '../video/supabase-video.storage.js';
import {normalized} from '../analysis/incident-screenshot.service.js';
import {timeline,sourceMoment,type Plan} from './plan.js';
export class BreakdownRenderer implements VideoRenderer{
 constructor(private storage:Storage,private objects:VideoObjects,private load:(id:string)=>Promise<{plan:Plan;sourcePath:string}>){ }
 async render(id:string,from:number,to:number,through:number,duration:number,output:string){
 const sourceDuration=(await this.storage.session(id)).durationMs;const {plan,sourcePath}=await this.load(id),dir=dirname(output),source=join(dir,'source.mp4');await writeFile(source,await this.objects.download(sourcePath));
 const browser=await playwright.launch(process.env.VERCEL?{args:chromium.args,executablePath:await chromium.executablePath(),headless:true}:{headless:true,...(process.env.SCREENSHOT_CHROMIUM_PATH?{executablePath:process.env.SCREENSHOT_CHROMIUM_PATH}:{})});let ff:ReturnType<typeof encoder>|undefined;
 try{const context=await browser.newContext({viewport:{width:1280,height:1000},acceptDownloads:false});await context.route('**/*',r=>r.abort());const page=await context.newPage();await page.setContent('<html><body style="margin:0"><div id="root"></div></body></html>');await page.addScriptTag({content:readFileSync(resolve('.source-context/breakdown.js'),'utf8')});
 const rectPage=await context.newPage();await rectPage.setContent('<html><body style="margin:0"><div id="rr"></div></body></html>');const require=createRequire(import.meta.url);await rectPage.addScriptTag({content:readFileSync(resolve(dirname(require.resolve('@rrweb/replay')),'../umd/replay.js'),'utf8')});
 const geometry=new Map<string,any>();
 for(const item of timeline(plan).scenes){const h=item.scene.highlight;if(!h)continue;try{
 const points=await this.storage.checkpoints(id),cp=points.filter(p=>p.tMs<=h.atSourceMs).at(-1)??points[0];if(!cp)continue;const events:any[]=[];for(let seq=cp.startSeq;seq<=through;){const batch=await this.storage.events(id,seq,Math.min(seq+499,through));if(!batch.length)break;events.push(...batch.filter(e=>e.tMs<=h.atSourceMs));if(batch.at(-1)!.tMs>h.atSourceMs)break;seq=batch.at(-1)!.seq+1;}
 const session=await this.storage.session(id),rr=normalized(events,session.startedAtMs);const rect=await rectPage.evaluate(({rr,offset,nodeId})=>{const root=document.getElementById('rr')!;root.replaceChildren();const p=new (window as any).rrwebReplay.Replayer(rr,{root,showWarning:false});try{p.pause(offset+.01);const node=p.getMirror().getNode(nodeId);if(!(node instanceof p.iframe.contentWindow.Element))return null;const b=node.getBoundingClientRect(),sw=Number(p.iframe.width)||1440,sh=Number(p.iframe.height)||900,scale=Math.min(1280/sw,800/sh,1);if(b.width<=0||b.height<=0||b.x<0||b.y<0||b.right>sw||b.bottom>sh)return null;return {x:b.x*scale,y:b.y*scale,width:b.width*scale,height:b.height*scale};}finally{p.destroy();}},{rr,offset:Math.max(0,h.atSourceMs-events[0].tMs),nodeId:h.targetNodeId});geometry.set(JSON.stringify(h),rect);
 }catch{/* Missing geometry is explicitly supported: overlay only. */}}
 ff=encoder(['-y','-f','image2pipe','-vcodec','mjpeg','-framerate','5','-i','pipe:0','-an','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-b:v','450k','-t',String((to-from)/1000),'-movflags','+faststart',output]);ff.process.stdin.on('error',()=>{});
 for(let at=from;at<to;at+=200){const item=timeline(plan).scenes.find(s=>at>=s.startMs&&at<s.startMs+s.durationMs);let image='';if(item){const moment=sourceMoment(item.scene,at-item.startMs),jpg=join(dir,'frame.jpg');const decode=encoder(['-y','-ss',String(Math.max(0,Math.min(moment,sourceDuration-200))/1000),'-i',source,'-frames:v','1',jpg]);decode.process.stdin.end();await decode.done;image='data:image/jpeg;base64,'+(await readFile(jpg)).toString('base64');}
 await page.evaluate(({plan,image,rect,frame})=>(window as any).drawBreakdown({plan,image,rect},frame),{plan,image,rect:item?.scene.highlight?geometry.get(JSON.stringify(item.scene.highlight))??null:null,frame:Math.round(at/200)});
 const frame=await page.screenshot({type:'jpeg',quality:80});if(!ff.process.stdin.write(frame))await Promise.race([once(ff.process.stdin,'drain'),ff.done.then(()=>{throw new Error('Кодировщик остановлен');})]);}
 ff.process.stdin.end();await ff.done;return {width:1280,height:1000};
 }finally{ff?.process.kill('SIGKILL');await browser.close();}
 }
 join(files:string[],output:string,dir:string){return new ReplayVideoRenderer(this.storage).join(files,output,dir);}
}
