import { record } from "@rrweb/record";
import { cleanPath, type RecordedEvent, type Cursor } from "../protocol/index";
export type Options = {
  endpoint: string;
  checkpointMs?: number;
  onState?: (s: any) => void;
};
export function create(options: Options) {
  const endpoint = options.endpoint.replace(/\/$/, "");
  const nativeFetch = window.fetch.bind(window);
  const KEY = "replay.demo.writer.v1";
  let saved: any;
  try {
    saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
  } catch {}
  const navigation = performance.getEntriesByType("navigation")[0] as
    PerformanceNavigationTiming | undefined;
  if (navigation?.type !== "reload") {
    saved = null;
    sessionStorage.removeItem(KEY);
  }
  let starting = false;
  let active = false,
    stopping = false,
    seq = 0,
    lastT = 0,
    startedAtMs = 0,
    id = "",
    token = "",
    queue: RecordedEvent[] = [],
    sending: Promise<void> | null = null,
    stopRecord: (() => void) | undefined,
    pendingMeta: any;
  let cursorTimer: ReturnType<typeof setTimeout> | undefined;
  let pairReady = false,
    ack = 0,
    queueBytes = 0,
    error = "",
    lostTail = false;
  let timers: number[] = [];
  const cleanup: Array<() => void> = [];
  let cursor: Cursor = {
      x: 0,
      y: 0,
      width: innerWidth,
      height: innerHeight,
      visible: false,
    },
    lastCursor = 0,
    lastActivity = Date.now();
  const persist = () =>
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        id,
        token,
        startedAtMs,
        ack,
        active,
        hadPending: queue.length > 0,
      }),
    );
  const state = () => ({ active, stopping, id, lastSeq: ack, error, lostTail });
  const notify = () => {
    options.onState?.(state());
    window.dispatchEvent(
      new CustomEvent("session-replay-state", { detail: state() }),
    );
  };
  const time = () =>
    (lastT = Math.max(lastT, Math.round(Date.now() - startedAtMs)));
  const fail = (e: unknown) => {
    error = e instanceof Error ? e.message : String(e);
    active = false;
    if (cursorTimer) clearTimeout(cursorTimer);
    stopRecord?.();
    stopRecord = undefined;
    timers.forEach(clearInterval);
    timers = [];
    cleanup.splice(0).forEach((fn) => fn());
    persist();
    notify();
  };
  async function post(path: string, body: any) {
    const response = await nativeFetch(endpoint + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok)
      throw Object.assign(new Error(data.error || "Ошибка API"), {
        status: response.status,
      });
    return data;
  }
  function push(kind: RecordedEvent["kind"], event: any, tMs = time()) {
    if (!active || !pairReady) return;
    const e = { seq: ++seq, tMs: Math.max(lastT, tMs), kind, event };
    lastT = e.tMs;
    queue.push(e);
    queueBytes += JSON.stringify(e).length * 2;
    if (queueBytes > 16 * 1024 * 1024) {
      fail(new Error("Очередь записи переполнена"));
      return;
    }
    persist();
    if (queueBytes >= 65536) void flush().catch(fail);
  }
  async function flush() {
    if (sending) {
      await sending;
      if (queue.length) return flush();
      return;
    }
    if (!queue.length) return;
    let count = 0,
      size = 0;
    for (let i = 0; i < queue.length; i++) {
      const e = queue[i];
      size += new TextEncoder().encode(JSON.stringify(e)).length;
      count = i + 1;
      if (e.kind === "rrweb" && e.event.type === 4) {
        if (queue[i + 1]) {
          size += new TextEncoder().encode(JSON.stringify(queue[++i])).length;
          count = i + 1;
        }
      }
      if (size >= 65536) break;
    }
    if (size > 4 * 1024 * 1024 - 100) throw new Error("Снимок превышает 4 МиБ");
    const batch = queue.slice(0, count);
    sending = (async () => {
      let attempt = 0;
      while (true) {
        try {
          const result = await post("/sessions/" + id + "/events", {
            events: batch,
          });
          ack = result.lastSeq;
          queue.splice(0, count);
          queueBytes = queue.reduce(
            (n, e) => n + JSON.stringify(e).length * 2,
            0,
          );
          persist();
          return;
        } catch (e: any) {
          if ((e.status && e.status < 500) || attempt++ >= 8) throw e;
          await new Promise((r) =>
            setTimeout(r, Math.min(5000, 250 * 2 ** attempt)),
          );
        }
      }
    })();
    try {
      await sending;
    } finally {
      sending = null;
    }
  }
  const allowedAttrs = new Set([
    "id",
    "class",
    "style",
    "_cssText",
    "width",
    "height",
    "viewBox",
    "viewbox",
    "d",
    "fill",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-dasharray",
    "stroke-dashoffset",
    "cx",
    "cy",
    "r",
    "transform",
    "xmlns",
    "role",
    "aria-label",
    "aria-expanded",
    "aria-hidden",
    "type",
    "placeholder",
    "checked",
    "disabled",
    "selected",
    "name",
    "value",
    "rr_width",
    "rr_height",
    "rr_scrollLeft",
    "rr_scrollTop",
    "data-synthetic",
    "data-testid",
    "offset",
    "stop-color",
    "stop-opacity",
    "gradientUnits",
    "gradientTransform",
    "x1",
    "x2",
    "y1",
    "y2",
    "text-anchor",
    "font-size",
    "opacity",
  ]);
  function sanitizeNode(node: any) {
    if (!node || typeof node !== "object") return;
    if (node.tagName === "script") {
      node.tagName = "noscript";
      node.childNodes = [];
      node.attributes = {};
    }
    if (node.attributes)
      for (const key of Object.keys(node.attributes)) {
        if (!allowedAttrs.has(key)) delete node.attributes[key];
        else if (key === "value") node.attributes[key] = "***";
        else if (key === "style" || key === "_cssText")
          node.attributes[key] = String(node.attributes[key]).replace(
            /url\s*\([^)]*\)/gi,
            "none",
          );
      }
    for (const child of node.childNodes ?? []) sanitizeNode(child);
  }
  function sanitize(event: any) {
    const e = structuredClone(event);
    if (e.type === 4)
      e.data.href = location.origin + cleanPath(location.pathname);
    if (e.type === 2) sanitizeNode(e.data.node);
    if (e.type === 3 && e.data.source === 0) {
      for (const a of e.data.adds ?? []) sanitizeNode(a.node);
      for (const a of e.data.attributes ?? []) {
        for (const k of Object.keys(a.attributes)) {
          if (!allowedAttrs.has(k)) delete a.attributes[k];
          else if (k === "value") a.attributes[k] = "***";
          else if (k === "style")
            a.attributes[k] = String(a.attributes[k]).replace(
              /url\s*\([^)]*\)/gi,
              "none",
            );
        }
      }
    }
    return e;
  }
  function emit(raw: any) {
    if (!active) return;
    const e = sanitize(raw);
    if (e.type === 4) {
      pendingMeta = e;
      return;
    }
    if (e.type === 2) {
      const t = pairReady ? time() : seq === 0 ? 0 : time();
      const meta = pendingMeta ?? {
        type: 4,
        data: {
          href: location.origin + cleanPath(location.pathname),
          width: innerWidth,
          height: innerHeight,
        },
        timestamp: Date.now(),
      };
      pairReady = true;
      push("rrweb", meta, t);
      push("rrweb", e, t);
      pendingMeta = null;
      return;
    }
    if (e.type === 3) push("rrweb", e);
  }
  function cursorEvent(event?: MouseEvent, visible = true) {
    if (event) {
      cursor = {
        x: event.clientX,
        y: event.clientY,
        width: innerWidth,
        height: innerHeight,
        visible,
      };
    } else
      cursor = { ...cursor, width: innerWidth, height: innerHeight, visible };
    const now = performance.now();
    if (now - lastCursor < 50 && visible) {
      if (!cursorTimer)
        cursorTimer = setTimeout(
          () => {
            cursorTimer = undefined;
            lastCursor = performance.now();
            push("cursor", cursor);
          },
          50 - (now - lastCursor),
        );
      return;
    }
    if (cursorTimer) {
      clearTimeout(cursorTimer);
      cursorTimer = undefined;
    }
    lastCursor = now;
    push("cursor", cursor);
  }
  function on(target: EventTarget, name: string, fn: EventListener) {
    target.addEventListener(name, fn, { passive: true });
    cleanup.push(() => target.removeEventListener(name, fn));
  }
  const requestPath = (url: string) => {
    try {
      const u = new URL(url, location.href);
      return u.origin === location.origin && ["/api/demo/action","/api/demo/rings"].includes(u.pathname)
        ? u.pathname
        : null;
    } catch {
      return null;
    }
  };
  function intercept() {
    const wrapper: typeof fetch = async (input, init) => {
      const path = requestPath(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url,
      );
      if (!path || !active) return nativeFetch(input, init);
      const requestId = crypto.randomUUID(),
        at = performance.now();
      push("request_start", {
        requestId,
        method: (
          init?.method ?? (input instanceof Request ? input.method : "GET")
        ).toUpperCase(),
        path,
        stackTrace:(new Error("Инициатор запроса").stack??"").split("\n").filter(line=>line.includes(location.origin)||line.startsWith("Error")).slice(0,12).map(line=>line.replace(/([?#])[^\s):]+/g,"")).join("\n").slice(0,6000),
      });
      try {
        const res = await nativeFetch(input, init);
        const end: any = {
          requestId,
          durationMs: Math.round(performance.now() - at),
          status: res.status,
          outcome: res.ok ? "success" : "http_error",
          responseReason: "Ответ недоступен",
        };
        if (Number(res.headers.get("content-length") ?? 0) <= 4096) {
          try {
            const body = await res.clone().json();
            if (
              typeof body.ok === "boolean" &&
              typeof body.code === "string" &&
              typeof body.message === "string" &&
              JSON.stringify(body).length <= 4096
            ) {
              end.response = {
                ok: body.ok,
                code: body.code,
                message: body.message,
              };
              delete end.responseReason;
            }
          } catch {}
        }
        push("request_end", end);
        return res;
      } catch (e: any) {
        push("request_end", {
          requestId,
          durationMs: Math.round(performance.now() - at),
          status: null,
          outcome:
            e.name === "AbortError"
              ? "aborted"
              : e.name === "TimeoutError"
                ? "timeout"
                : "network_error",
          responseReason: "Нет HTTP-ответа",
        });
        throw e;
      }
    };
    window.fetch = wrapper;
    cleanup.push(() => {
      if (window.fetch === wrapper) window.fetch = nativeFetch;
    });
    const open = XMLHttpRequest.prototype.open,
      send = XMLHttpRequest.prototype.send;
    const metadata = new WeakMap<
      XMLHttpRequest,
      { path: string | null; method: string }
    >();
    XMLHttpRequest.prototype.open = function (
      method: string,
      url: string | URL,
      ...rest: any[]
    ) {
      metadata.set(this, {
        method: method.toUpperCase(),
        path: requestPath(String(url)),
      });
      return (open as any).call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (
      body?: Document | XMLHttpRequestBodyInit | null,
    ) {
      const m = metadata.get(this);
      if (m?.path && active) {
        const requestId = crypto.randomUUID(),
          at = performance.now();
        let outcome = "success";
        push("request_start", { requestId, ...m });
        this.addEventListener("abort", () => (outcome = "aborted"), {
          once: true,
        });
        this.addEventListener("timeout", () => (outcome = "timeout"), {
          once: true,
        });
        this.addEventListener("error", () => (outcome = "network_error"), {
          once: true,
        });
        this.addEventListener(
          "loadend",
          () => {
            push("request_end", {
              requestId,
              durationMs: Math.round(performance.now() - at),
              status: this.status || null,
              outcome:
                outcome === "success"
                  ? this.status >= 400
                    ? "http_error"
                    : "success"
                  : outcome,
              responseReason: "XHR: только метаданные",
            });
          },
          { once: true },
        );
      }
      return send.call(this, body);
    };
    cleanup.push(() => {
      XMLHttpRequest.prototype.open = open;
      XMLHttpRequest.prototype.send = send;
    });
  }
  async function start() {
    if (active || starting || stopping) return state();
    if (!location.pathname.startsWith("/demo/"))
      throw new Error("Запись разрешена только в демо");
    starting = true;
    error = "";
    lostTail = false;
    const resume = saved?.active;
    id = resume ? saved.id : crypto.randomUUID();
    token = resume ? saved.token : crypto.randomUUID() + crypto.randomUUID();
    startedAtMs = resume ? saved.startedAtMs : Date.now();
    seq = 0;
    queue = [];
    queueBytes = 0;
    lastT = 0;
    pairReady = false;
    pendingMeta = null;
    try {
      let s = await post("/sessions", { id, startedAtMs });
      if (s.endedAtMs !== null) {
        saved = null;
        starting = false;
        return start();
      }
      seq = s.lastSeq;
      ack = seq;
      lostTail = !!(resume && saved.hadPending);
      lastT = s.durationMs;
      active = true;
      lastActivity = Date.now();
      persist();
      stopRecord = record({
        emit,
        maskAllInputs: true,
        maskTextSelector: "*",
        maskTextFn: (text, element) =>
          element?.closest("[data-synthetic]")
            ? text
            : text.replace(/\S/g, "*"),
        blockSelector: ".private, [data-private], .recorder-bar",
        inlineStylesheet: true,
        recordCanvas: false,
        collectFonts: false,
        sampling: { mousemove: false, mouseInteraction: false, input: "last" },
      });
      on(document, "mousemove", ((e: MouseEvent) =>
        cursorEvent(e)) as EventListener);
      on(document, "mouseout", ((e: MouseEvent) => {
        if (!e.relatedTarget) cursorEvent(e, false);
      }) as EventListener);
      on(window, "blur", (() =>
        cursorEvent(undefined, false)) as EventListener);
      for (const type of ["pointerdown", "keydown", "scroll"])
        on(window, type, (() => (lastActivity = Date.now())) as EventListener);
      const navigationEvent = () => push("semantic", {type:"navigation",path:cleanPath(location.pathname)});
      navigationEvent();
      for (const method of ["pushState", "replaceState"] as const) {
        const original=history[method];
        const wrapped: typeof original=function(this:History,...args){const result=original.apply(this,args);navigationEvent();return result;};
        history[method]=wrapped;cleanup.push(()=>{if(history[method]===wrapped)history[method]=original;});
      }
      on(window,"popstate",navigationEvent);
      on(document,"click",((event:MouseEvent)=>{
        const element=(event.target as Element)?.closest?.("button,a,[role=button]");
        if(!element?.closest("[data-synthetic]")||element.closest(".private,[data-private],.recorder-bar"))return;
        const label=(element.getAttribute("aria-label")??element.textContent??"").replace(/\s+/g," ").trim().slice(0,160);
        if(label)push("semantic",{type:"click",path:cleanPath(location.pathname),label,tag:element.tagName.toLowerCase()});
      }) as EventListener);
      on(window,"pagehide",(()=>{
        if(!active)return;
        // Keep the same writer identity on reload; the server waits for reconnection.
        const body={token,durationMs:time(),events:[] as RecordedEvent[]};
        for(const event of queue){body.events.push(event);if(new TextEncoder().encode(JSON.stringify(body)).length>48000){body.events.pop();break;}}
        void nativeFetch(endpoint+"/sessions/"+id+"/leave",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),keepalive:true}).catch(()=>{});
      }) as EventListener);
      intercept();
      timers.push(
        window.setInterval(
          () => {
            if (active) record.takeFullSnapshot(true);
          },
          Math.max(1000, options.checkpointMs ?? 30000),
        ),
        window.setInterval(() => void flush().catch(fail), 250),
        window.setInterval(
          () => void post("/sessions/" + id + "/heartbeat", {}).catch(() => {}),
          10000,
        ),
        window.setInterval(() => {
          if (Date.now() - lastActivity > 1800000) void stop();
        }, 10000),
      );
      notify();
      return state();
    } catch (e) {
      fail(e);
      throw e;
    } finally {
      starting = false;
    }
  }
  async function stop() {
    if (!active) return state();
    if (cursorTimer) {
      clearTimeout(cursorTimer);
      cursorTimer = undefined;
      push("cursor", cursor);
    }
    active = false;
    stopping = true;
    stopRecord?.();
    stopRecord = undefined;
    timers.forEach(clearInterval);
    timers = [];
    cleanup.splice(0).forEach((fn) => fn());
    persist();
    notify();
    try {
      await flush();
      await post("/sessions/" + id + "/end", { durationMs: time() });
      saved = null;
      sessionStorage.removeItem(KEY);
    } catch (e) {
      fail(e);
    } finally {
      stopping = false;
      notify();
    }
    return state();
  }
  const api = { start, stop, getState: state };

  return api;
}
