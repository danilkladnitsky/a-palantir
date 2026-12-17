import {readFile} from 'node:fs/promises';
export interface VideoObjects {upload(path:string,file:string):Promise<number>;download(path:string):Promise<Buffer>;signedUrl(path:string):Promise<string>;remove(paths:string[]):Promise<void>}
// Dedicated Auth principal, limited by RLS to one private bucket. No service_role key.
export class SupabaseVideoStorage implements VideoObjects {
 private access='';private expires=0;private signing:Promise<string>|null=null;
 constructor(private config={url:process.env.SUPABASE_URL??'',key:process.env.SUPABASE_PUBLISHABLE_KEY??'',email:process.env.VIDEO_STORAGE_EMAIL??'',password:process.env.VIDEO_STORAGE_PASSWORD??'',bucket:'session-videos'}){}
 get configured(){return !!(this.config.url&&this.config.key&&this.config.email&&this.config.password);}
 private async token():Promise<string>{if(this.access&&this.expires>Date.now()+60000)return this.access;if(this.signing)return this.signing;this.signing=(async()=>{const r=await fetch(this.config.url+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:this.config.key,'Content-Type':'application/json'},body:JSON.stringify({email:this.config.email,password:this.config.password}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('Авторизация хранилища видео: HTTP '+r.status);const d=await r.json();this.access=d.access_token;this.expires=Date.now()+d.expires_in*1000;return this.access;})();try{return await this.signing;}finally{this.signing=null;}}
 private async request(path:string,init:RequestInit={}){const r=await fetch(this.config.url+'/storage/v1/'+path,{...init,headers:{apikey:this.config.key,Authorization:'Bearer '+await this.token(),...init.headers},signal:AbortSignal.timeout(60000)});if(!r.ok)throw new Error('Хранилище видео: HTTP '+r.status);return r;}
 private object(path:string){if(!/^replays\/[0-9a-f-]{36}\/[a-zA-Z0-9._/-]+$/.test(path)||path.includes('..'))throw new Error('Неверный путь видео');return this.config.bucket+'/'+path;}
 async upload(path:string,file:string){const data=await readFile(file);await this.request('object/'+this.object(path),{method:'POST',headers:{'Content-Type':'video/mp4','x-upsert':'true'},body:data});return data.length;}
 async download(path:string){return Buffer.from(await(await this.request('object/authenticated/'+this.object(path))).arrayBuffer());}
 async signedUrl(path:string){const r=await this.request('object/sign/'+this.object(path),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:3600})});const d=await r.json();if(typeof d.signedURL!=='string'||!d.signedURL.startsWith('/object/sign/'))throw new Error('Не получена ссылка на видео');return this.config.url+'/storage/v1'+d.signedURL;}
 async remove(paths:string[]){if(!paths.length)return;for(const p of paths)this.object(p);await this.request('object/'+this.config.bucket,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes:paths})});}
}
