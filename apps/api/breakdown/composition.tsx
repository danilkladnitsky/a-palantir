import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Player} from '@remotion/player';
import {AbsoluteFill,useCurrentFrame} from 'remotion';
import {timeline,sourceMoment,type Plan} from './plan.js';
export function BreakdownComposition({plan,image,rect}:{plan:Plan;image:string;rect:{x:number;y:number;width:number;height:number}|null}){
 const at=useCurrentFrame()*200,track=timeline(plan),item=track.scenes.find(s=>at>=s.startMs&&at<s.startMs+s.durationMs),source=item?sourceMoment(item.scene,at-item.startMs):0;
 const intro=at<4000,outro=at>=track.durationMs-6000;
 const overlays=item?.scene.overlays.filter(o=>{const eventTime=item.startMs+(o.atSourceMs-item.scene.sourceStartMs)/item.scene.playbackRate+(item.scene.freezeAtSourceMs!==null&&o.atSourceMs>item.scene.freezeAtSourceMs?item.scene.freezeDurationMs:0);return at>=eventTime&&at<eventTime+o.displayDurationMs;})??[];
 return <AbsoluteFill style={{background:'#f5f3fb',fontFamily:'Arial,sans-serif',color:'#292435'}}>
 {image&&!intro&&!outro&&<img src={image} style={{position:'absolute',top:120,left:0,width:1280,height:800,objectFit:'contain'}}/>}
 <div style={{padding:'25px 36px',background:'#fff',height:120,boxSizing:'border-box',borderBottom:'2px solid #e3dced'}}><div style={{fontSize:15,color:'#8c72b0'}}>ALFA PEOPLE · ВИДЕОРАЗБОР · {intro?'ЦЕЛЬ ВИЗИТА':outro?'РЕЗУЛЬТАТ':`${Math.floor(source/60000)}:${Math.floor(source/1000%60).toString().padStart(2,'0')} ИСХОДНОГО ВИЗИТА`}</div><div style={{fontSize:29,fontWeight:700,marginTop:10,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{intro?plan.title:outro?'Чем закончился визит':item?.scene.title}</div></div>
 {(intro||outro)?<div style={{margin:'100px 80px',fontSize:31,lineHeight:1.5}}>{intro?plan.goal:plan.outcome}{outro&&plan.hypotheses.length>0&&<div style={{fontSize:22,color:'#806697',marginTop:35}}>Гипотезы агента: {plan.hypotheses.join(' · ')}</div>}</div>:<>
 {rect&&item?.scene.highlight&&source>=item.scene.highlight.atSourceMs&&source<=item.scene.highlight.atSourceMs+2500&&<div style={{position:'absolute',left:rect.x,top:rect.y+120,width:rect.width,height:rect.height,border:`5px solid ${item.scene.highlight.style==='error'?'#e64455':'#8a60df'}`,borderRadius:8,boxShadow:'0 0 0 4000px #15092722',boxSizing:'border-box'}}/>}
 <div style={{position:'absolute',bottom:0,left:0,right:0,background:'#fff',padding:'18px 30px',fontSize:22,minHeight:70,boxSizing:'border-box'}}>{item?.scene.explanation}</div>
 <div style={{position:'absolute',right:25,top:150,width:470,display:'flex',flexDirection:'column',gap:12}}>{overlays.slice(-2).map((o,i)=><div key={i} style={{padding:20,borderRadius:16,background:o.type==='network_error'?'#fff0f2':'#fff',border:'2px solid '+(o.type==='network_error'?'#e77b86':'#ded4ef'),boxShadow:'0 5px 25px #30204020'}}><b style={{fontSize:22}}>{o.title}</b><div style={{fontSize:18,marginTop:9,overflowWrap:'anywhere'}}>{o.description}</div><div style={{fontSize:12,marginTop:8,color:'#8e7e9c'}}>События: {o.evidenceSeqs.join(', ')}</div></div>)}</div>
 </>}
 </AbsoluteFill>;
}
// The worker supplies locally decoded source frames. No URL or code from the agent is executed.
const root=createRoot(document.getElementById('root')!);let player:any;
(window as any).drawBreakdown=async(props:any,frame:number)=>{flushSync(()=>root.render(<Player ref={(r:any)=>{player=r;}} component={BreakdownComposition} inputProps={props} durationInFrames={Math.ceil(timeline(props.plan).durationMs/200)} compositionWidth={1280} compositionHeight={1000} fps={5} controls={false} style={{width:1280,height:1000}}/>));player.seekTo(frame);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await Promise.all(Array.from(document.images).map(i=>i.decode().catch(()=>{})));};
