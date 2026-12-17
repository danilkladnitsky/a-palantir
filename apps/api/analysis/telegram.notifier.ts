import {videoWatchUrl,breakdownWatchUrl} from '../video/video-links.js';
import {Bot,InputFile} from 'grammy';
import {timingSafeEqual} from 'node:crypto';
import {AnalysisRepository} from './analysis.repository.js';
import {redact} from './privacy.js';
import type {ScreenshotCapture} from './incident-screenshot.service.js';
import {severityLabels,categoryLabels,type StoredIncident} from '../../../packages/protocol/analysis.js';
const stamp=(ms:number)=>new Date(ms).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'medium',timeStyle:'medium'});
const time=(ms:number)=>`${Math.floor(ms/60000)}:${Math.floor(ms/1000%60).toString().padStart(2,'0')}`;
export function incidentMarkdown(incident:StoredIncident,origin:string):string{return [
 '# '+incident.title,'',incident.description,...(breakdownWatchUrl(incident.sessionId,origin)?['','- Видеоразбор с пояснениями: '+breakdownWatchUrl(incident.sessionId,origin)]:[]), ...(videoWatchUrl(incident.sessionId,origin)?['',`- Видео всей сессии: ${videoWatchUrl(incident.sessionId,origin)}`]:[]),'',`- Сессия: ${incident.sessionId}`,`- Инцидент: ${incident.id}`,`- Время события: ${stamp(incident.occurredAtMs)} (МСК)`,`- Момент записи: ${time(incident.startedAtMs)} (${incident.startedAtMs} мс)`,`- Важность: ${severityLabels[incident.severity]}`,`- Категория: ${categoryLabels[incident.category]}`,`- Анализ: ${incident.analysisId}, версия ${incident.generation}`,`- Запись: ${origin}/admin/sessions/${incident.sessionId}?atMs=${incident.startedAtMs}`,'','## Влияние на пользователя',incident.userImpact,'','## Подтверждённые доказательства',...incident.evidence.map(e=>`- Событие ${e.seq}, ${time(e.tMs)} (${e.tMs} мс): ${e.description}`),'','## Технические подробности','```json',JSON.stringify(incident.technicalDetails,null,2),'```','','## Предполагаемая причина',incident.rootCause.hypothesis??'Недостаточно данных для установления причины.',`Уверенность гипотезы: ${{low:'низкая',medium:'средняя',high:'высокая'}[incident.rootCause.confidence]}`,'','## Рекомендации',...incident.recommendations.map(r=>'- '+r),'','Данные синтетические. Гипотеза не является подтверждённым диагнозом сервера.'
].join('\n');}
export type TelegramDelivery={messageId:number;documentId:number|null};
export interface TelegramTransport{send(chatId:string,text:string,document:string,filename:string,existingMessageId:number|null,image:Buffer|null,existingDocumentId:number|null):Promise<TelegramDelivery>}
export class TelegramNotifier{
 readonly bot:Bot|null;private transport:TelegramTransport;
 constructor(private repository:AnalysisRepository,private config={token:process.env.TELEGRAM_BOT_TOKEN??'',chatId:process.env.TELEGRAM_CHAT_ID??'',username:process.env.TELEGRAM_BOT_USERNAME??'a_palantir_bot',bindToken:process.env.TELEGRAM_BIND_TOKEN??'',origin:process.env.APP_ORIGIN??'http://localhost:5173'},transport?:TelegramTransport,private screenshots?:ScreenshotCapture){
 this.bot=config.token?new Bot(config.token,{client:{timeoutSeconds:20}}):null;
 this.transport=transport??{send:async(chatId,caption,document,filename,existing,image,existingDocument)=>{
  if(!this.bot)throw new Error('Telegram-бот не настроен');let messageId=existing,documentId=existingDocument;
  const edit=async(fn:()=>Promise<unknown>)=>{try{await fn();}catch(e:any){if(!/message is not modified/i.test(e.message??''))throw e;}};
  try{
   if(image){const photo=new InputFile(image,'incident.png');if(messageId)await edit(()=>this.bot!.api.editMessageMedia(chatId,messageId!,{type:'photo',media:photo,caption} as any));else messageId=(await this.bot.api.sendPhoto(chatId,photo,{caption})).message_id;
    const file=new InputFile(Buffer.from(document,'utf8'),filename);if(documentId&&documentId!==messageId)await edit(()=>this.bot!.api.editMessageMedia(chatId,documentId!,{type:'document',media:file,caption:'Полный отчёт об инциденте'} as any));else documentId=(await this.bot.api.sendDocument(chatId,file,{caption:'Полный отчёт об инциденте',reply_parameters:{message_id:messageId!}})).message_id;
   }else{const file=new InputFile(Buffer.from(document,'utf8'),filename);if(messageId){await edit(()=>this.bot!.api.editMessageMedia(chatId,messageId!,{type:'document',media:file,caption} as any));documentId=messageId;}else{messageId=(await this.bot.api.sendDocument(chatId,file,{caption})).message_id;documentId=messageId;}}
   return {messageId:messageId!,documentId};
  }catch(e:any){e.deliveredMessageId=messageId;e.deliveredDocumentId=documentId;throw e;}
 }};
 if(this.bot)this.bot.command('start',async ctx=>{const value=ctx.match.trim();const correct=!!config.bindToken&&value.length===config.bindToken.length&&timingSafeEqual(Buffer.from(value),Buffer.from(config.bindToken));if(!correct||ctx.chat.type!=='private'){await ctx.reply('Откройте персональную ссылку подключения из раздела «Настройки ИИ» в админке.');return;}try{await repository.bindRecipient(String(ctx.chat.id));await ctx.reply('✅ Личный чат подключён. Новые инциденты будут приходить сюда вместе с отчётом и ссылкой на запись.');}catch(e){await ctx.reply(redact(e instanceof Error?e.message:String(e),300));}});
 }
 async settings(){let chat=await this.repository.recipient();if(!chat&&this.config.chatId){await this.repository.bindRecipient(this.config.chatId);chat=this.config.chatId;}return {configured:!!this.config.token,bound:!!chat,username:this.config.username,bindingUrl:this.config.bindToken?`https://t.me/${this.config.username}?start=${this.config.bindToken}`:null};}
 async handleUpdate(update:any){if(!this.bot)throw new Error('Telegram-бот не настроен');await this.bot.init();await this.bot.handleUpdate(update);}
 async flush(){
  const configured=await this.settings(),chat=await this.repository.recipient(),deadline=Date.now()+45000;
  for(const pending of await this.repository.pendingNotifications()){
   if(Date.now()>deadline)break;const row=await this.repository.claimNotification(pending.id);if(!row)continue;let incident=this.repository.incident(row);let image:Buffer|null=row.screenshot_data?Buffer.from(row.screenshot_data,'base64'):null;
   if(!image&&this.screenshots){try{const end=incident.endedAtMs??incident.startedAtMs;const at=Math.max(end,...incident.evidence.filter(e=>e.tMs>=end&&e.tMs<=end+250).map(e=>e.tMs));const shot=await this.screenshots.capture(incident.sessionId,at);image=shot.buffer;await this.repository.saveScreenshot(incident.id,shot,null);incident={...incident,screenshotAvailable:true,screenshotAtMs:shot.atMs,screenshotIsFallback:shot.isFallback,screenshotError:null};}catch(e){const error=redact(e instanceof Error?e.message:String(e),700);await this.repository.saveScreenshot(incident.id,null,error);incident={...incident,screenshotError:error};}}
   if(!configured.configured||!chat){await this.repository.notificationResult(incident.id,'not_configured',null,'Личный чат Telegram ещё не подключён');continue;}
   try{
    const screenshotNote=image?(incident.screenshotIsFallback?'📷 Резервный снимок разметки, '+time(incident.screenshotAtMs??0):'📷 Интерфейс на момент инцидента'):'📷 Скриншот недоступен; причина указана в отчёте';
    const caption=redact([...(breakdownWatchUrl(incident.sessionId,this.config.origin)?['🎞 Видеоразбор: '+breakdownWatchUrl(incident.sessionId,this.config.origin)]:[]),`🔎 ${incident.title.slice(0,150)}`,`Важность: ${severityLabels[incident.severity]} · ${categoryLabels[incident.category]}`,`Сессия: ${incident.sessionId}`,`Когда: ${stamp(incident.occurredAtMs)} МСК · ${time(incident.startedAtMs)}`,incident.description.slice(0,140),screenshotNote,`${this.config.origin}/admin/sessions/${incident.sessionId}?atMs=${incident.startedAtMs}`,...(videoWatchUrl(incident.sessionId,this.config.origin)?['🎬 Видео всей сессии: '+videoWatchUrl(incident.sessionId,this.config.origin)]:[])].join('\n'),1000);
    const document=incidentMarkdown(incident,this.config.origin)+'\n\n## Скриншот\n'+screenshotNote+(incident.screenshotError?'\n'+incident.screenshotError:'');
    const sent=await this.transport.send(chat,caption,document,'incident-'+incident.id+'.md',incident.telegramMessageId,image,row.telegram_document_id===null?null:Number(row.telegram_document_id));await this.repository.notificationResult(incident.id,'sent',sent.messageId,null,sent.documentId);
   }catch(e:any){await this.repository.notificationResult(incident.id,'failed',e.deliveredMessageId??null,'Не удалось отправить в Telegram: '+redact(e.message??String(e),600),e.deliveredDocumentId??null);}
  }
 }
}
