import {
  createServer,
  type ServerResponse,
  type IncomingMessage,
} from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { Repository } from "./repository.js";
import type { Storage } from "./storage.js";
import {VisitSearchService} from "./search/visit-search.service.js";
import {BreakdownService} from "./breakdown/service.js";
import {VideoService} from "./video/video.service.js";
import {validVideoShare,validBreakdownShare} from "./video/video-links.js";
import {AnalysisService} from "./analysis/analysis.service.js";
import type {LLMProvider} from "./analysis/incident-analysis.agent.js";
import {
  HttpError,
  validateBatch,
  type RecordedEvent,
} from "../../packages/protocol/index.js";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function createApi<R extends Storage = Repository>(
  options: {
    path?: string;
    secret?: string;
    repository?: R;
    cloud?: boolean;
    defer?:(promise:Promise<unknown>)=>void;
    analysisProvider?:LLMProvider;
  } = {},
) {
  const repo = (options.repository ??
    new Repository(
      options.path ?? process.env.SQLITE_PATH ?? resolve("data/replay.sqlite"),
    )) as R;
  const secret =
    options.secret ??
    (process.env.ADMIN_SECRET || randomBytes(18).toString("base64url"));
  if (!options.secret && !process.env.ADMIN_SECRET)
    console.log("Local administrator password (this run only):", secret);
  const searchAgent=new VisitSearchService(repo,{defer:options.defer});
  const analysis=new AnalysisService(repo,{provider:options.analysisProvider,defer:options.defer,cloud:options.cloud,onComplete:id=>{void searchAgent.onAnalysisComplete(id);void breakdowns.schedule(id);}});
  const breakdowns=new BreakdownService(repo,{defer:options.defer,cloud:options.cloud});
  const videos=new VideoService(repo,{defer:options.defer,cloud:options.cloud,onComplete:id=>breakdowns.schedule(id)});
  const leaveTimers=new Set<()=>void>();let closing=false;
  const background=(work:Promise<unknown>)=>{const safe=work.catch(e=>console.error('Фоновая задача:',e instanceof Error?e.message:'Ошибка'));options.defer?.(safe);};
  const onEnded=async(id:string)=>{try{await videos.enqueue(id);}catch(e){console.error('Не удалось поставить видео в очередь');}if(analysis.configured){try{await analysis.enqueue(id);}catch(e){console.error('Не удалось поставить сессию в очередь анализа:',e instanceof Error?e.message:'Ошибка');}}};
  const subscribers = new Map<string, Set<ServerResponse>>();
  const readRequests = new WeakMap<ServerResponse, IncomingMessage>();
  async function broadcast(id: string, type: string, data: any, seq?: number) {
    for (const res of subscribers.get(id) ?? []) {
      try {
        await admin(readRequests.get(res)!);
      } catch {
        res.end();
        continue;
      }
      if (res.writableLength > 4 * 1024 * 1024) {
        res.end();
        continue;
      }
      res.write(
        `${seq ? "id: " + seq + "\n" : ""}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
      );
      if (type === "end") res.end();
    }
  }
  async function admin(req: IncomingMessage) {
    const token = /replay_admin=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
    if (!token || (await repo.adminExpires(hash(token))) < Date.now())
      throw new HttpError(401, "Требуется вход администратора");
  }
  async function writer(req: IncomingMessage, id: string,bodyToken?:string) {
    const row = await repo.raw(id);
    if (!row) throw new HttpError(404, "Сессия не найдена");
    if (
      row.write_hash !==
      hash(req.headers.authorization?.replace(/^Bearer /, "") ?? bodyToken ?? "")
    )
      throw new HttpError(403, "Нет права записи в этот визит");
  }
  function json(
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    data: any,
  ) {
    let body = Buffer.from(JSON.stringify(data));
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    if (
      body.length > 1024 &&
      req.headers["accept-encoding"]?.includes("gzip")
    ) {
      body = gzipSync(body);
      res.setHeader("Content-Encoding", "gzip");
    }
    res.writeHead(status);
    res.end(body);
  }
  async function read(req: IncomingMessage) {
    if ((req as any).body !== undefined) {
      const body = (req as any).body;
      if (Buffer.byteLength(JSON.stringify(body)) > 4 * 1024 * 1024)
        throw new HttpError(413, "Пачка превышает 4 МиБ");
      return typeof body === "string" ? JSON.parse(body) : body;
    }
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const c of req) {
      length += c.length;
      if (length > 4 * 1024 * 1024)
        throw new HttpError(413, "Пачка превышает 4 МиБ");
      chunks.push(c);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString() || "{}");
    } catch {
      throw new HttpError(400, "Неверный JSON");
    }
  }
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      const method = req.method;
      if (
        req.headers.origin &&
        ![
          "http://localhost:5173",
          "http://127.0.0.1:5173",
          "http://localhost:3000",
          "http://127.0.0.1:3000",
          "https://" + req.headers.host,
          process.env.APP_ORIGIN,
        ].includes(req.headers.origin)
      )
        throw new HttpError(403, "Источник запроса не разрешён");
      if (!path.startsWith("/api/"))
        throw new HttpError(404, "Метод API не найден");
      if (path === "/api/health") return json(req, res, 200, { ok: true });
      if(path==='/api/telegram/webhook'&&method==='POST'){
        const expected=process.env.TELEGRAM_WEBHOOK_SECRET,provided=req.headers['x-telegram-bot-api-secret-token'];
        if(!expected||typeof provided!=='string'||hash(expected)!==hash(provided))throw new HttpError(403,'Нет доступа к обработчику Telegram');
        await analysis.notifier.handleUpdate(await read(req));analysis.flushNotifications();return json(req,res,200,{ok:true});
      }
      if(path==='/api/internal/analysis/run'&&method==='POST'){
        const expected=process.env.AI_WORKER_SECRET;if(!expected||hash(req.headers.authorization??'')!==hash('Bearer '+expected))throw new HttpError(403,'Нет доступа к обработчику анализа');
        const body=await read(req);if(body.id){if(!/^[0-9a-f-]{36}$/i.test(body.id))throw new HttpError(400,'Неверный номер задачи');analysis.schedule(body.id);}else background(analysis.resume());return json(req,res,202,{ok:true});
      }
      if(path==='/api/internal/video/run'&&method==='POST'){
        const expected=process.env.AI_WORKER_SECRET;if(!expected||hash(req.headers.authorization??'')!==hash('Bearer '+expected))throw new HttpError(403,'Нет доступа к обработчику видео');
        const body=await read(req);if(body.id){if(typeof body.id!=='string'||!/^[0-9a-f-]{36}$/i.test(body.id))throw new HttpError(400,'Неверный номер визита');videos.schedule(body.id);}else {background(videos.resume());background(breakdowns.resume());}return json(req,res,202,{ok:true});
      }
      if(path==='/api/internal/breakdown/run'&&method==='POST'){
        const expected=process.env.AI_WORKER_SECRET;if(!expected||hash(req.headers.authorization??'')!==hash('Bearer '+expected))throw new HttpError(403,'Нет доступа к сборке видеоразбора');const body=await read(req);if(body.id){if(typeof body.id!=='string'||!/^[0-9a-f-]{36}$/i.test(body.id))throw new HttpError(400,'Неверный номер визита');background(breakdowns.schedule(body.id));}else background(breakdowns.resume());return json(req,res,202,{ok:true});
      }
      const breakdownMatch=/^\/api\/sessions\/([0-9a-f-]{36})\/breakdown(?:\/(file|watch|retry))?$/.exec(path);
      if(breakdownMatch){const id=breakdownMatch[1],action=breakdownMatch[2],token=url.searchParams.get('token')??'',shared=(action==='file'||action==='watch')&&validBreakdownShare(id,token);if(!shared)await admin(req);await repo.session(id);
        if(method==='POST'&&action==='retry'){await breakdowns.repository.retry(id);background(breakdowns.schedule(id));return json(req,res,202,{ok:true});}if(method!=='GET')throw new HttpError(405,'Метод не поддерживается');
        const row=await breakdowns.repository.raw(id),video=row?breakdowns.repository.map(row):null;
        if(!action){background(breakdowns.resume());return json(req,res,200,{configured:breakdowns.configured,video,previousReady:!!row?.object_path,plan:row?.plan_json?JSON.parse(row.plan_json):null,generation:Number(row?.generation??0)});}
        if(action==='file'){if(!row?.object_path)throw new HttpError(409,'Видеоразбор ещё не готов');res.writeHead(302,{'Location':await breakdowns.signedUrl(id),'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});res.end();return;}
        const file=`/api/sessions/${id}/breakdown/file`+(shared?'?token='+encodeURIComponent(token):'');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});res.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8">${video?.status==='completed'?'':'<meta http-equiv="refresh" content="15">'}<title>Видеоразбор визита</title></head><body style="font:18px Arial;background:#f5f3fb;margin:30px"><h1>Видеоразбор визита</h1><p>${video?.status==='completed'?'Готово':video?.status==='failed'?'Ошибка сборки. Повтор доступен в админке.':'Собирается автоматически после анализа и полной записи.'}</p>${row?.object_path?`<video controls playsinline style="width:100%;max-height:85vh" src="${file}"></video><p><a href="${file}">Скачать видеоразбор MP4</a></p>`:''}</body></html>`);return;
      }
      const videoMatch=/^\/api\/sessions\/([0-9a-f-]{36})\/video(?:\/(file|watch|retry))?$/.exec(path);
      if(videoMatch){const id=videoMatch[1],action=videoMatch[2],shared=(action==='file'||action==='watch')&&validVideoShare(id,url.searchParams.get('token')??'');if(!shared)await admin(req);await repo.session(id);
        if(method==='POST'&&action==='retry'){await videos.repository.retry(id);await videos.enqueue(id);return json(req,res,202,{ok:true});}
        if(method!=='GET')throw new HttpError(405,'Метод не поддерживается');
        const job=await videos.repository.get(id);
        if(!action){background(videos.resume());return json(req,res,200,{configured:videos.configured,video:job});}
        if(action==='file'){const target=await videos.signedUrl(id);res.writeHead(302,{'Location':target,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});res.end();return;}
        if(action==='watch'){
          const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
          const file=`/api/sessions/${id}/video/file`+(shared?'?token='+encodeURIComponent(url.searchParams.get('token')!):'');
          const status=job?.status==='completed'?'Видео готово':job?.status==='failed'?'Не удалось собрать видео':'Видео собирается';
          const content=job?.status==='completed'?`<video controls playsinline preload="metadata" src="${file}" style="width:100%;max-height:80vh"></video><p><a href="${file}">Скачать MP4</a></p>`:`<p>${job?Math.floor(100*job.renderedMs/job.durationMs):0}% · Страница обновится автоматически</p>${job?.errorMessage?'<p>'+escape(job.errorMessage)+'</p>':''}`;
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${job?.status==='completed'?'':'<meta http-equiv="refresh" content="15">'}<title>Видео визита</title></head><body style="font:16px system-ui;background:#f7f5fb;color:#302839;margin:24px auto;max-width:1280px;padding:0 16px"><h1>${status}</h1><p>Визит ${id} · Восстановление по rrweb · 5 кадров/с · Приватные поля скрыты</p>${content}</body></html>`);return;
        }
      }
      if(path==='/api/analysis/settings'&&method==='GET'){await admin(req);return json(req,res,200,{ai:analysis.settings(),telegram:await analysis.notifier.settings()});}
      if(path==='/api/agent/chats'){
        await admin(req);if(method==='GET')return json(req,res,200,{items:await searchAgent.repository.chats(),configured:searchAgent.configured});if(method==='POST')return json(req,res,201,await searchAgent.repository.createChat());throw new HttpError(405,'Метод не поддерживается');
      }
      if(path==='/api/agent/reindex'&&method==='POST'){await admin(req);background(searchAgent.refreshIndex());return json(req,res,202,{ok:true});}
      const chatMatch=/^\/api\/agent\/chats\/([0-9a-f-]{36})\/messages$/.exec(path);
      if(chatMatch){await admin(req);if(!await searchAgent.repository.thread(chatMatch[1]))throw new HttpError(404,'Чат не найден');if(method==='GET'){background(searchAgent.resume());return json(req,res,200,{items:await searchAgent.repository.messages(chatMatch[1])});}if(method==='POST'){const body=await read(req);if(typeof body.content!=='string'||!body.content.trim()||body.content.length>3000)throw new HttpError(400,'Сообщение должно содержать от 1 до 3000 символов');return json(req,res,202,await searchAgent.add(chatMatch[1],body.content.trim()));}throw new HttpError(405,'Метод не поддерживается');}
      const searchResult=/^\/api\/agent\/messages\/([0-9a-f-]{36})\/(results|retry)$/.exec(path);
      if(searchResult){await admin(req);if(searchResult[2]==='retry'&&method==='POST'){if(!await searchAgent.repository.retry(searchResult[1]))throw new HttpError(409,'Ответ уже выполняется или завершён');searchAgent.schedule(searchResult[1]);return json(req,res,202,{ok:true});}if(searchResult[2]==='results'&&method==='GET'){const offset=Number(url.searchParams.get('offset')??0);if(!Number.isSafeInteger(offset)||offset<0)throw new HttpError(400,'Неверная страница результатов');const result=await searchAgent.repository.resultPage(searchResult[1],offset);if(!result)throw new HttpError(404,'Сообщение не найдено');return json(req,res,200,result);}throw new HttpError(405,'Метод не поддерживается');}
      if(path==='/api/incident-groups'&&method==='GET'){await admin(req);return json(req,res,200,{items:await analysis.repository.groups()});}
      if(path==='/api/incidents'&&method==='GET'){
        await admin(req);const limit=Number(url.searchParams.get('limit')??50);if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new HttpError(400,'Неверное число инцидентов');const severity=url.searchParams.get('severity')??undefined;if(severity&&!['info','low','medium','high','critical'].includes(severity))throw new HttpError(400,'Неверная важность');const sessionId=url.searchParams.get('sessionId')??undefined;if(sessionId&&!/^[0-9a-f-]{36}$/i.test(sessionId))throw new HttpError(400,'Неверный номер сессии');const groupId=url.searchParams.get('groupId')??undefined;if(groupId&&!/^[0-9a-f-]{36}$/i.test(groupId))throw new HttpError(400,'Неверная группа');background(analysis.resume());return json(req,res,200,await analysis.repository.incidents({sessionId,groupId,severity,limit,cursor:url.searchParams.get('cursor')??undefined}));
      }
      const imageMatch=/^\/api\/incidents\/([0-9a-f-]{36})\/screenshot$/.exec(path);
      if(imageMatch&&method==='GET'){await admin(req);const image=await analysis.repository.screenshot(imageMatch[1]);if(!image)throw new HttpError(404,'Скриншот ещё не готов или недоступен');res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(image);return;}
      const retryMatch=/^\/api\/incidents\/([0-9a-f-]{36})\/telegram\/retry$/.exec(path);
      if(retryMatch&&method==='POST'){await admin(req);await analysis.repository.retryNotification(retryMatch[1]);analysis.flushNotifications();return json(req,res,202,{ok:true});}
      const analysisMatch=/^\/api\/sessions\/([0-9a-f-]{36})\/analysis(?:\/(status))?$/.exec(path);
      if(analysisMatch){await admin(req);const id=analysisMatch[1];await repo.session(id);if(method==='POST'&&!analysisMatch[2]){const body=await read(req);if(body.force!==undefined&&typeof body.force!=='boolean')throw new HttpError(400,'Неверный параметр повторного анализа');const ended=await repo.session(id);if(ended.endedAtMs!==null)await videos.enqueue(id);const job=await analysis.enqueue(id,body.force===true);return json(req,res,job.status==='completed'?200:202,job);}if(method==='GET'){const job=await analysis.repository.get(id);if(job&&(job.status==='queued'||job.status==='running'))analysis.schedule(job.id);analysis.flushNotifications();return json(req,res,200,analysisMatch[2]?{status:job?.status??'not_started',completedParts:job?.completedParts??0,totalParts:job?.totalParts??0,generation:job?.generation??0}:job);}throw new HttpError(405,'Метод не поддерживается');}
      if (path === "/api/admin/login" && method === "POST") {
        const b = await read(req);
        if (
          typeof b.secret !== "string" ||
          !timingSafeEqual(
            Buffer.from(hash(b.secret)),
            Buffer.from(hash(secret)),
          )
        )
          throw new HttpError(401, "Неверный пароль");
        const token = randomBytes(32).toString("base64url");
        await repo.createAdmin(hash(token), Date.now() + 8 * 3600000);
        res.setHeader(
          "Set-Cookie",
          `replay_admin=${token}; ${options.cloud ? "Secure; " : ""}HttpOnly; SameSite=Strict; Path=/api; Max-Age=28800`,
        );
        return json(req, res, 200, { ok: true });
      }
      if (path === "/api/admin/logout" && method === "POST") {
        const token = /replay_admin=([^;]+)/.exec(
          req.headers.cookie ?? "",
        )?.[1];
        if (token) await repo.deleteAdmin(hash(token));
        res.setHeader(
          "Set-Cookie",
          "replay_admin=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0",
        );
        return json(req, res, 200, { ok: true });
      }
      if(path==='/api/demo/rings'&&method==='POST'){
        const body=await read(req);await new Promise(resolve=>setTimeout(resolve,700));
        return json(req,res,body.fail===true?503:200,{ok:body.fail!==true,code:body.fail===true?'RINGS_UNAVAILABLE':'OK',message:body.fail===true?'Сервис «Кольца» не удалось загрузить. Попробуйте ещё раз.':'Сервис «Кольца» загружен'});
      }
      if (path === "/api/demo/action" && method === "POST") {
        const b = await read(req);
        await new Promise((r) =>
          setTimeout(r, Math.min(5000, Math.max(0, Number(b.delay) || 600))),
        );
        return json(req, res, b.fail ? 500 : 200, {
          ok: !b.fail,
          code: b.fail ? "DEMO_ERROR" : "OK",
          message: b.fail
            ? "Не удалось выполнить действие. Попробуйте ещё раз."
            : "Действие успешно выполнено",
        });
      }
      if (path === "/api/sessions" && method === "POST") {
        const b = await read(req);
        const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
        if (
          !/^[0-9a-f-]{36}$/i.test(b.id) ||
          !Number.isSafeInteger(b.startedAtMs) ||
          b.startedAtMs < 0 ||
          token.length < 32
        )
          throw new HttpError(400, "Неверные параметры сессии");
        const s = await repo.create(b.id, b.startedAtMs, hash(token));
        await repo.touch(b.id);
        return json(req, res, 200, {
          id: s.id,
          lastSeq: s.lastSeq,
          durationMs: s.durationMs,
          endedAtMs: s.endedAtMs,
        });
      }
      if (path === "/api/sessions" && method === "GET") {
        await admin(req);
        const limit = Number(url.searchParams.get("limit") ?? 50);
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
          throw new HttpError(400, "Неверный размер страницы");
        const page=await repo.all(limit,url.searchParams.get('cursor')??undefined);const summaries=await analysis.repository.summaries(page.items.map(s=>s.id));return json(req,res,200,{...page,items:page.items.map(s=>({...s,...summaries.get(s.id)}))});
      }
      const match =
        /^\/api\/sessions\/([0-9a-f-]{36})(?:\/(events|heartbeat|end|leave|chunk|live|network))?$/.exec(
          path,
        );
      if (!match) throw new HttpError(404, "Метод API не найден");
      const [, id, action] = match;
      if(method==='POST'&&action==='leave'){
        const body=await read(req);await writer(req,id,body.token);if(body.events?.length){const result=await repo.append(id,validateBatch({events:body.events}));if(result.events.length)await broadcast(id,'events',result.events,result.session.lastSeq);}
        if(!Number.isSafeInteger(body.durationMs)||body.durationMs<0)throw new HttpError(400,'Неверная длительность');const leaveAt=Date.now();await repo.markLeave(id,leaveAt);const graceMs=Math.max(100,Math.min(30000,Number(process.env.SESSION_END_GRACE_MS??15000)));
        background((async()=>{await new Promise<void>(resolve=>{const timer=setTimeout(()=>{leaveTimers.delete(cancel);resolve();},graceMs);const cancel=()=>{clearTimeout(timer);resolve();};leaveTimers.add(cancel);});if(closing)return;const ended=await repo.finalizeLeave(id,leaveAt,body.durationMs);if(ended){await broadcast(id,'end',ended,ended.lastSeq);await onEnded(id);}})());
        return json(req,res,200,{ok:true,graceMs});
      }
      if (method === "POST") {
        await writer(req, id);
        const b = await read(req);
        if (action === "events") {
          const result = await repo.append(id, validateBatch(b));
          if (result.events.length)
            await broadcast(
              id,
              "events",
              result.events,
              result.events.at(-1)!.seq,
            );
          return json(req, res, 200, {
            lastSeq: result.session.lastSeq,
            durationMs: result.session.durationMs,
          });
        }
        if (action === "heartbeat") {
          await repo.touch(id);
          return json(req, res, 200, { ok: true });
        }
        if (action === "end") {
          if (!Number.isSafeInteger(b.durationMs) || b.durationMs < 0)
            throw new HttpError(400, "Неверная длительность");
          const s = await repo.end(id, b.durationMs);
          await broadcast(id, "end", s, s.lastSeq);
          await onEnded(id);
          return json(req, res, 200, s);
        }
      }
      if (method !== "GET") throw new HttpError(405, "Метод не поддерживается");
      await admin(req);
      const s = await repo.session(id);
      if (!action)
        return json(req, res, 200, {
          ...s,
          checkpoints: await repo.checkpoints(id),
        });
      const intParam = (name: string, fallback?: number) => {
        const raw = url.searchParams.get(name);
        if (raw === null) return fallback;
        const n = Number(raw);
        if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n))
          throw new HttpError(400, "Invalid " + name);
        return n;
      };
      if (action === "chunk") {
        const chunk = await repo.chunk(
          id,
          intParam("atMs", 0)!,
          intParam("afterSeq"),
          intParam("throughSeq"),
        );
        if (!chunk) {
          res.writeHead(204);
          res.end();
          return;
        }
        return json(req, res, 200, chunk);
      }
      if (action === "network") {
        const at = intParam("atMs", s.durationMs)!;
        if (at > s.durationMs) throw new HttpError(416, "Время находится за концом записи");
        const after = intParam("afterSeq", 0)!;
        const rows = (await repo.events(id, after + 1, s.lastSeq)).filter(
          (e) => e.kind.startsWith("request_") && e.tMs <= at,
        );
        const events = rows.slice(0, 500);
        return json(req, res, 200, {
          events,
          nextAfterSeq: rows.length > 500 ? events.at(-1)!.seq : null,
        });
      }
      if (options.cloud && action === "live") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        res.flushHeaders();
        let closed = false,
          ready = false,
          readySent = false,
          through = 0;
        res.on("close", () => (closed = true));
        const send = (type: string, data: any, seq?: number) => {
          if (closed) return;
          if (res.writableLength > 4 * 1024 * 1024) {
            res.end();
            closed = true;
            return;
          }
          res.write(
            `${seq ? "id: " + seq + "\n" : ""}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
          );
        };
        const last = Number(req.headers["last-event-id"]);
        if (Number.isSafeInteger(last) && last > 0 && last <= s.lastSeq) {
          through = last;
          ready = true;
        }
        const deadline = Date.now() + 240000;
        while (!closed && Date.now() < deadline) {
          await admin(req);
          const current = await repo.session(id);
          const boundary = current.lastSeq;
          if (!ready) {
            const points = await repo.checkpoints(id);
            const cp = points.filter((p) => p.startSeq <= boundary).at(-1);
            if (cp) {
              const chunk = await repo.chunk(id, cp.tMs, undefined, boundary);
              send("restore", { ...chunk, events: [] });
              through = cp.startSeq - 1;
              ready = true;
            }
          }
          if (ready) {
            if (boundary > through) {
              const events = await repo.events(id, through + 1, boundary);
              send("events", events, boundary);
              through = boundary;
            }
            if (!readySent) {
              send("ready", { throughSeq: through, tMs: current.durationMs });
              readySent = true;
            }
          }
          if (current.endedAtMs !== null) {
            send("end", current, through);
            break;
          }
          res.write(": heartbeat\n\n");
          await new Promise((r) => setTimeout(r, 750));
        }
        res.end();
        return;
      }
      if (action === "live") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        res.flushHeaders();
        let set = subscribers.get(id);
        if (!set) {
          set = new Set();
          subscribers.set(id, set);
        }
        set.add(res);
        readRequests.set(res, req);
        const send = (type: string, data: any, seq?: number) =>
          res.write(
            `${seq ? "id: " + seq + "\n" : ""}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
          );
        const boundary = s.lastSeq;
        const last = Number(req.headers["last-event-id"]);
        const cp = (await repo.checkpoints(id)).at(-1);
        if (last > 0 && last <= boundary) {
          send("events", await repo.events(id, last + 1, boundary), boundary);
          send("ready", { throughSeq: boundary, tMs: s.durationMs });
        } else if (cp) {
          send("restore", await repo.chunk(id, cp.tMs));
          send(
            "events",
            await repo.events(id, cp.startSeq, boundary),
            boundary,
          );
          send("ready", { throughSeq: boundary, tMs: s.durationMs });
        } else {
          const originalWrite = res.write.bind(res);
          let first = true;
          res.write = ((chunk: any, ...args: any[]) => {
            const result = (originalWrite as any)(chunk, ...args);
            if (first && typeof chunk === "string" && chunk.startsWith("id:")) {
              first = false;
              void (async () => {
                const current = await repo.session(id);
                send("ready", {
                  throughSeq: current.lastSeq,
                  tMs: current.durationMs,
                });
              })();
            }
            return result;
          }) as any;
        }
        if (s.endedAtMs !== null) {
          send("end", s, boundary);
          res.end();
        }
        const timer = setInterval(async () => {
          try {
            await admin(req);
          } catch {
            res.end();
            return;
          }
          res.write(": heartbeat\n\n");
        }, 10000);
        req.on("close", () => {
          clearInterval(timer);
          set!.delete(res);
          if (!set!.size) subscribers.delete(id);
        });
        return;
      }
      throw new HttpError(404, "Метод API не найден");
    } catch (error) {
      const e =
        error instanceof HttpError
          ? error
          : new HttpError(500, "Внутренняя ошибка сервера");
      if (e.status === 500) console.error(error);
      if (!res.headersSent)
        json(req, res, e.status, { error: e.message, ...e.extra });
      else res.end();
    }
  };
  const server = createServer(handler);
  return {
    server,
    handler,
    repo,
    analysis,
    videos,
    searchAgent,
    close: async () => {
      closing=true;for(const cancel of leaveTimers)cancel();leaveTimers.clear();
      await analysis.close();
      await searchAgent.close();
      await videos.close();
      await breakdowns.close();
      for (const set of subscribers.values()) for (const res of set) res.end();
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
      await repo.close();
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { server } = createApi();
  server.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () =>
    console.log("API http://localhost:" + (process.env.PORT ?? 3000)),
  );
}
