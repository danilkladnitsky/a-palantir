export function redact(text:string,max=3000):string{
 let value=String(text);
 for(const key of ['AI_API_KEY','TELEGRAM_BOT_TOKEN','ADMIN_SECRET','DATABASE_URL','AI_WORKER_SECRET','TELEGRAM_BIND_TOKEN','TELEGRAM_WEBHOOK_SECRET','VIDEO_STORAGE_PASSWORD','VIDEO_SHARE_SECRET']){const secret=process.env[key];if(secret)value=value.split(secret).join('[скрыто]');}
 return value.replace(/\b(?:Bearer\s+)[^\s"<>]+/gi,'Bearer [скрыто]').replace(/\bsk-[\w-]{8,}/g,'[ключ скрыт]').replace(/\b\d{7,12}:[\w-]{20,}/g,'[токен скрыт]').replace(/postgres(?:ql)?:\/\/[^\s"<>]+/gi,'[подключение скрыто]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[почта скрыта]').replace(/(?:\+?7|8)[\s()-]*\d{3}[\s()-]*\d{3}[\s()-]*\d{2}[\s()-]*\d{2}/g,'[телефон скрыт]').slice(0,max);
}
export function safeJson(value:unknown,max=4096):unknown{
 const walk=(v:any,depth:number):any=>{if(depth>16)return '[глубина сокращена]';if(typeof v==='string')return /^[0-9a-f-]{36}$/i.test(v)?v:redact(v,Math.min(max,6000));if(Array.isArray(v))return v.map(item=>walk(item,depth+1));if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([k])=>!(/^(?:authorization|cookie|password|apiKey|token|secret)$/i.test(k))).map(([k,item])=>[k,walk(item,depth+1)]));return v;};
 const cleaned=walk(value??null,0);return JSON.stringify(cleaned).length<=max?cleaned:'[данные сокращены]';
}
