import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Replayer } from "@rrweb/replay";
import "@rrweb/replay/dist/style.css";
import { api, clock, date } from "../../shared/client";
import type {
  Session,
  RecordedEvent,
  Chunk,
  Cursor,
  Checkpoint,
  SideState,
} from "../../../../packages/protocol/index";
import "./style.css";
import {SearchAgentPage} from "./SearchAgentPage";
import {BreakdownPanel} from "./BreakdownPanel";
import {VideoPanel} from "./VideoPanel";
import {AnalysisPanel,IncidentsPage,AnalysisSettings} from "./AnalysisPanel";
function Login({ onLogin }: { onLogin: () => void }) {
  const [secret, setSecret] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="admin-logo">◉</div>
        <div className="eyebrow">ALFA PEOPLE · ЛОКАЛЬНЫЙ СТЕНД</div>
        <h1>
          Каждое действие
          <br />
          рассказывает историю.
        </h1>
        <p>
          Войдите, чтобы наблюдать за сессиями
          <br />и воспроизводить путь пользователя.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api("/admin/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ secret }),
              });
              onLogin();
            } catch (e: any) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Пароль администратора
            <input
              type="password"
              autoComplete="current-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Из .env или терминала API"
              required
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "Подключаемся…" : "Войти в Session Replay →"}
          </button>
        </form>
        <a href="/demo/">← Открыть демо Alfa People</a>
      </div>
      <div className="login-visual">
        <div />
        <div />
        <div />
        <span>
          Session
          <br />
          <b>Replay.</b>
        </span>
        <small>Наблюдайте. Понимайте. Улучшайте.</small>
      </div>
    </div>
  );
}
function Status({ status }: { status: Session["status"] }) {
  return (
    <span className={"status " + status}>
      <i />
      {status === "live"
        ? "Live"
        : status === "ended"
          ? "Завершена"
          : "Связь потеряна"}
    </span>
  );
}
function SessionList() {
  const [sessions, setSessions] = useState<Session[]>([]),
    [tab, setTab] = useState("all"),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [cursor, setCursor] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const data = await api("/sessions");
      setSessions(data.items);
      setCursor(data.nextCursor);
      setError("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);
  const items = sessions.filter((s) => tab === "all" || s.status === "live");
  return (
    <main className="admin-main">
      <div className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</div>
      <div className="title-row">
        <div>
          <h1>Сессии пользователей</h1>
          <p>Путь пользователя — от первого клика до результата.</p>
        </div>
        <a className="primary" href="/demo/" target="_blank" rel="noreferrer">
          Открыть демо ↗
        </a>
      </div>
      <div className="stats">
        <div>
          <span>Всего визитов</span>
          <strong>{sessions.length}</strong>
        </div>
        <div>
          <span>Сейчас в эфире</span>
          <strong className="green">
            {sessions.filter((s) => s.status === "live").length}
            <i />
          </strong>
        </div>
        <div>
          <span>Событий записано</span>
          <strong>
            {sessions
              .reduce((n, s) => n + s.lastSeq, 0)
              .toLocaleString("ru-RU")}
          </strong>
        </div>
      </div>
      <section className="sessions-panel">
        <div className="panel-heading">
          <div className="tabs">
            <button
              className={tab === "all" ? "selected" : ""}
              onClick={() => setTab("all")}
            >
              Все сессии <span>{sessions.length}</span>
            </button>
            <button
              className={tab === "live" ? "selected" : ""}
              onClick={() => setTab("live")}
            >
              <i /> Live
            </button>
          </div>
          <small>
            Обновление каждые 5 секунд <span className="refresh-dot">↻</span>
          </small>
        </div>
        {error && (
          <div className="error">
            {error} <button onClick={refresh}>Повторить</button>
          </div>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>ВИЗИТ</th>
                <th>НАЧАЛО</th>
                <th>ДЛИТЕЛЬНОСТЬ</th>
                <th>СОБЫТИЯ</th>
                <th>СТАТУС</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link className="session-id" to={"/admin/sessions/" + s.id}>
                      <span className="session-icon">↗</span>
                      <span className="visit-copy"><strong>{s.analysisTitle??s.id.slice(0,8)}</strong><small>{s.analysisDescription??s.id.slice(9,23)}</small>{s.incidentCount? <em>{s.incidentCount} инцидентов</em>:s.analysisStatus==='completed'?<em className="visit-clean">Без инцидентов</em>:null}</span>
                    </Link>
                  </td>
                  <td>{date(s.startedAtMs)}</td>
                  <td className="mono">{clock(s.durationMs)}</td>
                  <td className="mono">{s.lastSeq}</td>
                  <td>
                    <Status status={s.status} />
                  </td>
                  <td>
                    <Link
                      className="open-session"
                      to={"/admin/sessions/" + s.id}
                    >
                      Смотреть →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading ? (
          <div className="empty">Загружаем сессии…</div>
        ) : (
          !items.length && (
            <div className="empty">
              <span>◎</span>
              <h3>
                {tab === "live"
                  ? "Сейчас нет активных сессий"
                  : "Первая история ещё впереди"}
              </h3>
              <p>Откройте демо и нажмите Start, чтобы начать запись.</p>
            </div>
          )
        )}
        {cursor && (
          <button
            className="load-more"
            onClick={async () => {
              const data = await api(
                "/sessions?cursor=" + encodeURIComponent(cursor),
              );
              setSessions((s) => [...s, ...data.items]);
              setCursor(data.nextCursor);
            }}
          >
            Загрузить ещё
          </button>
        )}
      </section>
      <div className="list-footnote">
        <span>◈</span> Запись включается только по кнопке Start на странице
        демо. В админке SDK отсутствует.
      </div>
    </main>
  );
}
function checkpointAt(points: Checkpoint[], at: number) {
  let lo = 0,
    hi = points.length - 1,
    best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].tMs <= at) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return points[best];
}
function normalized(events: RecordedEvent[], started: number) {
  return events
    .filter((e) => e.kind === "rrweb")
    .map((e) => {
      const event = structuredClone(e.event);
      event.timestamp = started + e.tMs;
      if (event.type === 2) {
        const visit = (n: any) => {
          if (n.tagName === "head")
            n.childNodes.unshift({
              id: -1000000,
              type: 2,
              tagName: "meta",
              attributes: {
                "http-equiv": "Content-Security-Policy",
                content:
                  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; frame-src 'none';",
              },
              childNodes: [],
            });
          if (n.tagName === "script") {
            n.tagName = "noscript";
            n.attributes = {};
            n.childNodes = [];
          }
          if (n.attributes)
            for (const k of [
              "src",
              "srcset",
              "href",
              "action",
              "formaction",
              "poster",
              "data",
            ])
              delete n.attributes[k];
          for (const child of n.childNodes ?? []) visit(child);
        };
        visit(event.data.node);
      }
      return event;
    });
}
function Viewer() {
  const [videoSeek,setVideoSeek]=useState<{atMs:number;token:number}|null>(null);
  const { id } = useParams();
  const [search, setSearch] = useSearchParams();
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(""),
    [emptyReason, setEmptyReason] = useState(""),
    [loading, setLoading] = useState(true),
    [live, setLive] = useState(false),
    [connection, setConnection] = useState("Подключение…"),
    [position, setPosition] = useState(Number(search.get("atMs")) || 0),
    [playing, setPlaying] = useState(false),
    [cursor, setCursor] = useState<Cursor | null>(null),
    [network, setNetwork] = useState<RecordedEvent[]>([]),
    [selectedReq, setSelectedReq] = useState(""),
    [scale, setScale] = useState(1),
    [viewport, setViewport] = useState({ width: 1440, height: 900 }),
    [stats, setStats] = useState({ requests: 0, bytes: 0 });
  const root = useRef<HTMLDivElement>(null),
    outer = useRef<HTMLDivElement>(null),
    player = useRef<Replayer | null>(null),
    current = useRef<Chunk | null>(null),
    cache = useRef(new Map<number, { chunk: Chunk; bytes: number }>()),
    inflight = useRef(new Map<number, Promise<Chunk>>()),
    abort = useRef<{ controller: AbortController; key: number } | null>(null),
    operation = useRef(0),
    positionRef = useRef(position),
    playingRef = useRef(false),
    sessionRef = useRef(session),
    eventsRef = useRef<RecordedEvent[]>([]),
    side = useRef<SideState>({ cursor: null, requests: [] }),
    dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    liveRef = useRef(false);
  sessionRef.current = session;
  positionRef.current = position;
  liveRef.current = live;
  function destroy() {
    player.current?.destroy();
    player.current = null;
    root.current?.replaceChildren();
  }
  function display(at: number) {
    let c = side.current.cursor;
    for (const event of eventsRef.current) {
      if (event.tMs > at) break;
      if (event.kind === "cursor") c = event.event;
    }
    setCursor(c);
    setNetwork([
      ...side.current.requests,
      ...eventsRef.current.filter(
        (e) => e.kind.startsWith("request_") && e.tMs <= at,
      ),
    ]);
  }
  function mount(
    events: RecordedEvent[],
    s: Session,
    at: number,
    isLive = false,
  ) {
    if (!root.current) return;
    destroy();
    const rr = normalized(events, s.startedAtMs);
    setEmptyReason("");
    const hasPage = rr.some(
      (event) =>
        event.type === 2 &&
        event.data?.node?.childNodes?.some(
          (node: any) =>
            node.tagName === "html" &&
            node.childNodes?.some((child: any) => child.tagName === "body"),
        ),
    );
    if (rr.length < 2 || !hasPage) {
      setEmptyReason(
        "В этой записи нет снимка страницы. Это технический визит; создайте новую запись из демо.",
      );
      return;
    }
    const meta = rr.find((e) => e.type === 4);
    if (meta) setViewport({ width: meta.data.width, height: meta.data.height });
    const p = new Replayer(rr as any, {
      root: root.current,
      liveMode: false,
      showWarning: false,
      mouseTail: false,
      insertStyleRules: [".recorder-bar {visibility:hidden !important}"],
    });
    player.current = p;
    p.pause(Math.max(0, at - events[0].tMs) + 0.01);
    if (isLive) p.startLive(s.startedAtMs + at);
  }
  async function load(at: number, s: Session): Promise<Chunk> {
    const cp = checkpointAt(s.checkpoints ?? [], at);
    if (!cp) throw new Error("В записи пока нет полного снимка");
    const hit = cache.current.get(cp.startSeq);
    if (hit) {
      cache.current.delete(cp.startSeq);
      cache.current.set(cp.startSeq, hit);
      return hit.chunk;
    }
    const pending = inflight.current.get(cp.startSeq);
    if (pending) return pending;
    const controller = new AbortController();
    abort.current = { controller, key: cp.startSeq };
    const promise = (async () => {
      let chunk: Chunk | null = null,
        after: number | undefined,
        through: number | undefined;
      let bytes = 0;
      const all: RecordedEvent[] = [];
      do {
        const q = new URLSearchParams({ atMs: String(cp.tMs) });
        if (after !== undefined) q.set("afterSeq", String(after));
        if (through !== undefined) q.set("throughSeq", String(through));
        const page = await api<Chunk>("/sessions/" + s.id + "/chunk?" + q, {
          signal: controller.signal,
        });
        if (!page) throw new Error("Полный снимок ещё не получен");
        bytes += new TextEncoder().encode(JSON.stringify(page)).length;
        setStats((st) => ({
          requests: st.requests + 1,
          bytes:
            st.bytes + new TextEncoder().encode(JSON.stringify(page)).length,
        }));
        chunk = page;
        all.push(...page.events);
        through = page.throughSeq;
        after = page.nextAfterSeq ?? undefined;
      } while (after !== undefined);
      chunk!.events = all;
      cache.current.set(cp.startSeq, { chunk: chunk!, bytes });
      while (
        cache.current.size > 3 ||
        [...cache.current.values()].reduce((n, c) => n + c.bytes, 0) >
          12 * 1024 * 1024
      )
        cache.current.delete(cache.current.keys().next().value!);
      return chunk!;
    })();
    inflight.current.set(cp.startSeq, promise);
    try {
      return await promise;
    } finally {
      inflight.current.delete(cp.startSeq);
    }
  }
  async function seek(
    at: number,
    s = sessionRef.current,
    resume = playingRef.current,
  ) {
    if (!s) return;
    const point = checkpointAt(s.checkpoints ?? [], at);
    if (abort.current && abort.current.key !== point?.startSeq)
      abort.current.controller.abort();
    const op = ++operation.current;
    setLoading(true);
    setError("");
    try {
      const chunk = await load(at, s);
      if (op !== operation.current) return;
      current.current = chunk;
      eventsRef.current = chunk.events;
      side.current = chunk.sideState;
      mount(chunk.events, s, at);
      display(at);
      setPosition(at);
      positionRef.current = at;
      playingRef.current = resume;
      setPlaying(resume);
      if (resume) player.current?.play(at - chunk.startMs);
      setLoading(false);
      setSearch({ atMs: String(Math.round(at)) }, { replace: true });
    } catch (e: any) {
      if (op === operation.current && e.name !== "AbortError") {
        setError(e.message);
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    let cancelled = false,
      source: EventSource | null = null,
      timer: ReturnType<typeof setInterval> | null = null;
    setLoading(true);
    cache.current.clear();
    eventsRef.current = [];
    let ready = false,
      lastSeq = 0;
    void (async () => {
      try {
        const s = await api<Session>("/sessions/" + id);
        if (cancelled) return;
        setSession(s);
        sessionRef.current = s;
        const isLive = s.status === "live";
        setLive(isLive);
        liveRef.current = isLive;
        if (!isLive) {
          setConnection(
            s.status === "disconnected" ? "Связь потеряна" : "Архив",
          );
          await seek(
            Math.min(s.durationMs, Number(search.get("atMs")) || 0),
            s,
            false,
          );
          return;
        }
        source = new EventSource("/api/sessions/" + id + "/live");
        source.addEventListener("restore", (e: any) => {
          const chunk: Chunk = JSON.parse(e.data);
          eventsRef.current = [];
          side.current = chunk.sideState;
          lastSeq = chunk.startSeq - 1;
          ready = false;
          setConnection("Восстановление состояния…");
        });
        source.addEventListener("events", (e: any) => {
          const batch: RecordedEvent[] = JSON.parse(e.data);
          for (const event of batch) {
            if (event.seq <= lastSeq) continue;
            if (lastSeq && event.seq !== lastSeq + 1) {
              setError("Нарушен порядок событий");
              source?.close();
              return;
            }
            lastSeq = event.seq;
            eventsRef.current.push(event);
            if (ready && event.kind === "rrweb")
              for (const rr of normalized([event], s.startedAtMs))
                player.current?.addEvent(rr as any);
          }
          if (ready && batch.length) {
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    lastSeq,
                    durationMs: Math.max(prev.durationMs, batch.at(-1)!.tMs),
                  }
                : prev,
            );
          }
        });
        source.addEventListener("ready", (e: any) => {
          const data = JSON.parse(e.data);
          if (!ready) {
            mount(eventsRef.current, s, data.tMs, true);
            display(data.tMs);
            ready = true;
          }
          setConnection("Прямой эфир");
          setPosition(data.tMs);
          positionRef.current = data.tMs;
          setLoading(false);
        });
        source.addEventListener("end", async () => {
          source?.close();
          ready = false;
          setLive(false);
          liveRef.current = false;
          playingRef.current = false;
          setPlaying(false);
          setConnection("Архив");
          const ended = await api<Session>("/sessions/" + id);
          setSession(ended);
          sessionRef.current = ended;
          cache.current.clear();
          await seek(ended.durationMs, ended, false);
        });
        source.onerror = () =>
          setConnection("Связь потеряна · переподключение…");
        source.onopen = () => {
          if (ready) setConnection("Прямой эфир");
        };
        timer = setInterval(async () => {
          try {
            const meta = await api<Session>("/sessions/" + id);
            if (!cancelled) {
              setSession(meta);
              if (meta.status === "disconnected")
                setConnection("Связь потеряна");
            }
          } catch {}
        }, 5000);
      } catch (e: any) {
        setError(e.message);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      source?.close();
      if (timer) clearInterval(timer);
      abort.current?.controller.abort();
      operation.current++;
      destroy();
      if (dragTimer.current) clearTimeout(dragTimer.current);
    };
  }, [id]);
  useEffect(() => {
    let frame: number;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const elapsed = now - last;
      last = now;
      const s = sessionRef.current;
      if (liveRef.current && player.current && s) {
        const first = eventsRef.current[0]?.tMs ?? 0;
        const at = Math.max(first, first + player.current.getCurrentTime());
        setPosition(at);
        display(at);
      } else if (playingRef.current && s && current.current) {
        const chunk = current.current;
        const at = Math.min(s.durationMs, positionRef.current + elapsed);
        positionRef.current = at;
        setPosition(at);
        display(at);
        if (chunk.endMsExclusive !== null && at >= chunk.endMsExclusive) {
          playingRef.current = false;
          void seek(chunk.endMsExclusive, s, true);
        } else if (at >= s.durationMs) {
          playingRef.current = false;
          setPlaying(false);
          player.current?.pause();
        } else if (
          chunk.endMsExclusive !== null &&
          chunk.endMsExclusive - at <= 3000
        )
          void load(chunk.endMsExclusive, s).catch(() => {});
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const resize = () => {
      if (outer.current)
        setScale(
          Math.min(
            1,
            (outer.current.clientWidth - 40) / viewport.width,
            840 / viewport.height,
          ),
        );
    };
    const observer = new ResizeObserver(resize);
    if (outer.current) observer.observe(outer.current);
    resize();
    return () => observer.disconnect();
  }, [viewport]);
  async function networkHistory() {
    if (!session) return;
    const all: RecordedEvent[] = [];
    let after: number | undefined;
    do {
      const data = await api(
        "/sessions/" +
          id +
          "/network?atMs=" +
          Math.min(Math.round(positionRef.current), session.durationMs) +
          (after ? "&afterSeq=" + after : ""),
      );
      all.push(...data.events);
      after = data.nextAfterSeq ?? undefined;
    } while (after);
    setNetwork(all);
  }
  const starts = network.filter((e) => e.kind === "request_start");
  const unique = [
    ...new Map(starts.map((e) => [e.event.requestId, e])).values(),
  ];
  const selected = unique.find((e) => e.event.requestId === selectedReq);
  const end = network.find(
    (e) => e.kind === "request_end" && e.event.requestId === selectedReq,
  );
  return (
    <main className="admin-main viewer-page">
      <Link className="back" to="/admin/">
        ← Все сессии
      </Link>
      <div className="title-row viewer-title">
        <div>
          <div className="eyebrow">
            {live ? "НАБЛЮДЕНИЕ В РЕАЛЬНОМ ВРЕМЕНИ" : "ВОСПРОИЗВЕДЕНИЕ СЕССИИ"}
          </div>
          <h1>
            Визит <span className="mono">{id?.slice(0, 8)}</span>
          </h1>
          <p className="full-id">{id}</p>
        </div>
        <div>
          <span className={"connection " + (live ? "is-live" : "")}>
            {connection}
          </span>
          {session && (
            <small>
              {date(session.startedAtMs)} · {session.lastSeq} событий
            </small>
          )}
        </div>
      </div>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      <div className="viewer-layout">
        <section className="player-panel">
          <div className="browser-chrome">
            <div>
              <i />
              <i />
              <i />
            </div>
            <span>Alfa People · изолированный просмотр</span>
            <small>
              {viewport.width} × {viewport.height}
            </small>
          </div>
          <div
            className="replay-outer"
            ref={outer}
            style={{ height: Math.max(220, viewport.height * scale + 40) }}
          >
            <div
              className="scaled-replay"
              style={{
                width: viewport.width,
                height: viewport.height,
                transform: `scale(${scale})`,
              }}
            >
              <div ref={root} className="replay-root" />
              {cursor?.visible && (
                <div
                  className="cursor"
                  data-testid="replay-cursor"
                  style={{ left: cursor.x, top: cursor.y }}
                >
                  <svg width="21" height="26" viewBox="0 0 21 26">
                    <path
                      d="M1 1v22l6-6 5 8 4-2-5-8h8z"
                      fill="#8155ed"
                      stroke="white"
                      strokeWidth="1.5"
                    />
                  </svg>
                  <span>Пользователь</span>
                </div>
              )}
            </div>
            {loading && (
              <div className="player-loading">Восстанавливаем состояние…</div>
            )}
            {!loading && !player.current && (
              <div className="player-loading">
                {emptyReason || "В сессии пока нет полного снимка"}
              </div>
            )}
          </div>
          <div className="player-controls">
            <button
              className="play"
              disabled={live || loading || !session?.lastSeq || !player.current}
              onClick={() => {
                const next = !playingRef.current;
                playingRef.current = next;
                setPlaying(next);
                if (next)
                  player.current?.play(
                    positionRef.current - (current.current?.startMs ?? 0),
                  );
                else player.current?.pause();
              }}
              aria-label={playing ? "Пауза" : "Воспроизвести"}
            >
              {playing ? "Ⅱ" : "▶"}
            </button>
            <button
              disabled={live || loading}
              onClick={() => void seek(0)}
              aria-label="С начала"
            >
              ↺
            </button>
            <span className="time mono">
              {clock(position)}{" "}
              <b>
                /{" "}
                {clock(Math.max(session?.durationMs ?? 0, live ? position : 0))}
              </b>
            </span>
            <span className="playback-label">{live ? "● В ЭФИРЕ" : "1×"}</span>
          </div>
          <div className="timeline">
            <input
              aria-label="Перемотка"
              type="range"
              min="0"
              max={session?.durationMs ?? 0}
              step="1"
              value={Math.min(position, session?.durationMs ?? 0)}
              disabled={live || !session?.checkpoints?.length}
              onChange={(e) => {
                const at = Number(e.target.value);
                setPosition(at);
                if (dragTimer.current) clearTimeout(dragTimer.current);
                dragTimer.current = setTimeout(() => void seek(at), 150);
              }}
              onPointerUp={(e) => {
                if (dragTimer.current) clearTimeout(dragTimer.current);
                void seek(Number(e.currentTarget.value));
              }}
            />
            {session?.checkpoints?.map((c) => (
              <span
                key={c.startSeq}
                className="checkpoint"
                title={"Контрольная точка " + clock(c.tMs)}
                style={{
                  left:
                    Math.max(0, (100 * c.tMs) / (session.durationMs || 1)) +
                    "%",
                }}
              />
            ))}
          </div>
          <div className="player-caption">
            <span>
              ◈ Контрольных точек: {session?.checkpoints?.length ?? 0}
            </span>
            <span>
              {stats.requests} запросов · {(stats.bytes / 1024).toFixed(1)} КиБ
            </span>
          </div>
        </section>
        <aside className="network-panel">
          <div className="panel-heading">
            <h2>
              <span>⇄</span> Сеть
            </h2>
            <button
              onClick={networkHistory}
              title="Показать запросы предыдущих интервалов"
            >
              ↻
            </button>
          </div>
          <div className="network-summary">
            {unique.length} запросов <span>Только разрешённые метаданные</span>
          </div>
          {!unique.length ? (
            <div className="network-empty">
              <span>⌁</span>
              <h3>Запросов пока нет</h3>
              <p>
                Действия из лаборатории демо
                <br />
                появятся здесь.
              </p>
            </div>
          ) : (
            <div className="requests">
              {unique.map((r) => {
                const result = network.find(
                  (e) =>
                    e.kind === "request_end" &&
                    e.event.requestId === r.event.requestId,
                );
                return (
                  <button
                    className={
                      "request " +
                      (selectedReq === r.event.requestId ? "selected" : "")
                    }
                    key={r.event.requestId}
                    onClick={() => setSelectedReq(r.event.requestId)}
                  >
                    <div>
                      <strong>{r.event.method}</strong>
                      <span
                        className={
                          result?.event.outcome === "success"
                            ? "success"
                            : "failed"
                        }
                      >
                        {result?.event.status ?? (result ? "—" : "Выполняется")}
                      </span>
                    </div>
                    <p>{r.event.path}</p>
                    <small>
                      {clock(r.tMs)} ·{" "}
                      {result
                        ? result.event.durationMs + " мс"
                        : "Выполняется…"}
                    </small>
                  </button>
                );
              })}
            </div>
          )}
          {selected && (
            <div className="request-detail">
              <div className="eyebrow">ДЕТАЛИ ЗАПРОСА</div>
              <dl>
                <dt>Начало</dt>
                <dd>{selected.tMs} мс</dd>
                <dt>Конец</dt>
                <dd>{end ? end.tMs + " мс" : "Выполняется"}</dd>
                <dt>Результат</dt>
                <dd>{{success:"Успешно",http_error:"Ошибка HTTP",network_error:"Ошибка сети",aborted:"Отменён",timeout:"Время ожидания истекло"}[end?.event.outcome as string] ?? "Выполняется"}</dd>
              </dl>
              <pre>
                {end?.event.response
                  ? JSON.stringify(end.event.response, null, 2)
                  : (end?.event.responseReason ?? "Запрос ещё выполняется")}
              </pre>
              {!live && (
                <button onClick={() => void seek(selected.tMs)}>
                  Перейти к моменту →
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
      {id&&<VideoPanel sessionId={id} seekRequest={videoSeek}/>}
      {id&&<BreakdownPanel sessionId={id}/>}
      {id&&<AnalysisPanel sessionId={id} onSeek={at=>{setVideoSeek({atMs:at,token:Date.now()});if(!liveRef.current)void seek(Math.min(session?.durationMs??at,at),sessionRef.current,false);}}/>}
    </main>
  );
}
function App() {
  const [auth, setAuth] = useState<boolean | null>(null);
  useEffect(() => {
    void api("/sessions?limit=1")
      .then(() => setAuth(true))
      .catch(() => setAuth(false));
  }, []);
  if (auth === null)
    return <div className="initial-loading">Подключение к Session Replay…</div>;
  if (!auth) return <Login onLogin={() => setAuth(true)} />;
  return (
    <div className="admin-app">
      <header className="admin-header">
        <Link to="/admin/" className="admin-brand">
          <span>◉</span> Session Replay<small>ALFA PEOPLE</small>
        </Link>
        <nav>
          <Link to="/admin/">Сессии</Link>
          <Link to="/admin/incidents">Инциденты</Link>
          <Link to="/admin/agent">✦ Агент</Link>
          <Link to="/admin/settings">Настройки ИИ</Link>
          <a href="/demo/" target="_blank" rel="noreferrer">
            Демо ↗
          </a>
        </nav>
        <div className="local-tag">
          <i /> Демонстрационный стенд
        </div>
        <button
          className="logout"
          onClick={async () => {
            await api("/admin/logout", { method: "POST" });
            setAuth(false);
          }}
        >
          Выйти
        </button>
      </header>
      <Routes>
        <Route path="/admin/" element={<SessionList />} />
        <Route path="/admin/incidents" element={<IncidentsPage />} />
        <Route path="/admin/settings" element={<AnalysisSettings />} />
        <Route path="/admin/agent" element={<SearchAgentPage />} />
        <Route path="/admin/sessions/:id" element={<Viewer />} />
        <Route path="*" element={<SessionList />} />
      </Routes>
      <footer className="admin-footer">
        SESSION REPLAY MVP{" "}
        <span>Синтетические данные · защищённый просмотр</span>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
