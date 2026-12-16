import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  HttpError,
  type RecordedEvent,
  type Session,
  type SideState,
  type Chunk,
} from "../../packages/protocol/index.js";
export class Repository {
  db: DatabaseSync;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,started_at_ms INTEGER NOT NULL,last_seen_at_ms INTEGER NOT NULL,ended_at_ms INTEGER,last_seq INTEGER NOT NULL DEFAULT 0,duration_ms INTEGER NOT NULL DEFAULT 0,write_hash TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS admin_sessions(token_hash TEXT PRIMARY KEY,expires_at_ms INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS sessions_recent ON sessions(started_at_ms DESC,id DESC);
 CREATE TABLE IF NOT EXISTS events(session_id TEXT NOT NULL REFERENCES sessions(id),seq INTEGER NOT NULL CHECK(seq>0),t_ms INTEGER NOT NULL CHECK(t_ms>=0),kind TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(session_id,seq)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS checkpoints(session_id TEXT NOT NULL REFERENCES sessions(id),start_seq INTEGER NOT NULL,t_ms INTEGER NOT NULL,side_state TEXT NOT NULL,PRIMARY KEY(session_id,start_seq)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS checkpoints_by_time ON checkpoints(session_id,t_ms DESC,start_seq DESC);`);
    if(!(this.db.prepare('PRAGMA table_info(sessions)').all() as any[]).some(r=>r.name==='leave_at_ms'))this.db.exec('ALTER TABLE sessions ADD COLUMN leave_at_ms INTEGER');
  }
  markLeave(id:string,at:number){this.db.prepare('UPDATE sessions SET leave_at_ms=?,last_seen_at_ms=? WHERE id=? AND ended_at_ms IS NULL').run(at,Date.now(),id);}
  finalizeLeave(id:string,at:number,duration:number){const row=this.db.prepare('UPDATE sessions SET ended_at_ms=?,duration_ms=MAX(duration_ms,?),leave_at_ms=NULL WHERE id=? AND leave_at_ms=? AND ended_at_ms IS NULL RETURNING id').get(Date.now(),duration,id,at);return row?this.session(id):null;}
  raw(id: string): any {
    return this.db.prepare("SELECT * FROM sessions WHERE id=?").get(id);
  }
  session(id: string): Session {
    const r = this.raw(id);
    if (!r) throw new HttpError(404, "Session not found");
    return {
      id: r.id,
      startedAtMs: r.started_at_ms,
      lastSeenAtMs: r.last_seen_at_ms,
      endedAtMs: r.ended_at_ms,
      lastSeq: r.last_seq,
      durationMs: r.duration_ms,
      status:
        r.ended_at_ms !== null
          ? "ended"
          : Date.now() - r.last_seen_at_ms < 30000
            ? "live"
            : "disconnected",
    };
  }
  checkpoints(id: string) {
    return this.db
      .prepare(
        "SELECT start_seq AS startSeq,t_ms AS tMs FROM checkpoints WHERE session_id=? ORDER BY t_ms,start_seq",
      )
      .all(id) as any[];
  }
  create(id: string, start: number, hash: string) {
    const old = this.raw(id);
    if (old) {
      if (old.write_hash !== hash) throw new HttpError(403, "Writer denied");
      if (old.started_at_ms !== start)
        throw new HttpError(409, "Start time conflict");
      return this.session(id);
    }
    this.db
      .prepare(
        "INSERT INTO sessions(id,started_at_ms,last_seen_at_ms,write_hash) VALUES(?,?,?,?)",
      )
      .run(id, start, Date.now(), hash);
    return this.session(id);
  }
  all(limit: number, cursor?: string) {
    let args: any[] = [];
    let where = "";
    if (cursor) {
      try {
        const [t, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
        if (!Number.isSafeInteger(t) || typeof id !== "string") throw 0;
        where = " WHERE (started_at_ms,id)<(?,?)";
        args = [t, id];
      } catch {
        throw new HttpError(400, "Invalid cursor");
      }
    }
    const rows = this.db
      .prepare(
        "SELECT id,started_at_ms FROM sessions" +
          where +
          " ORDER BY started_at_ms DESC,id DESC LIMIT ?",
      )
      .all(...args, limit + 1) as any[];
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((r) => this.session(r.id)),
      nextCursor: more
        ? Buffer.from(JSON.stringify([last.started_at_ms, last.id])).toString(
            "base64url",
          )
        : null,
    };
  }
  events(id: string, from: number, to: number) {
    return (
      this.db
        .prepare(
          "SELECT seq,t_ms,kind,payload FROM events WHERE session_id=? AND seq>=? AND seq<=? ORDER BY seq",
        )
        .all(id, from, to) as any[]
    ).map((r) => ({
      seq: r.seq,
      tMs: r.t_ms,
      kind: r.kind,
      event: JSON.parse(r.payload),
    })) as RecordedEvent[];
  }
  append(id: string, events: RecordedEvent[]) {
    const s = this.session(id);
    const conflict = () =>
      new HttpError(409, "Sequence conflict", { expectedSeq: s.lastSeq + 1 });
    let previous = events[0].seq - 1,
      t = -1;
    for (const e of events) {
      if (e.seq !== previous + 1 || e.tMs < t) throw conflict();
      previous = e.seq;
      t = e.tMs;
    }
    const duplicate = events.filter((e) => e.seq <= s.lastSeq);
    for (const e of duplicate) {
      const old = this.events(id, e.seq, e.seq)[0];
      if (!isDeepStrictEqual(old, e)) throw conflict();
    }
    const fresh = events.filter((e) => e.seq > s.lastSeq);
    if (!fresh.length) return { session: s, events: [] };
    if (s.endedAtMs !== null) throw new HttpError(409, "Session ended");
    if (fresh[0].seq !== s.lastSeq + 1 || fresh[0].tMs < s.durationMs)
      throw conflict();
    const history = this.events(id, 1, s.lastSeq);
    const state: SideState = { cursor: null, requests: [] };
    for (const e of history) this.applySide(state, e);
    let hasPoint = this.checkpoints(id).length > 0;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const insert = this.db.prepare("INSERT INTO events VALUES(?,?,?,?,?)");
      for (let i = 0; i < fresh.length; i++) {
        const e = fresh[i];
        if (e.kind === "rrweb" && e.event.type === 4) {
          const next = fresh[i + 1];
          if (
            !next ||
            next.kind !== "rrweb" ||
            next.event.type !== 2 ||
            next.tMs !== e.tMs ||
            (!hasPoint && e.tMs !== 0)
          )
            throw new HttpError(
              400,
              "Checkpoint must be an atomic Meta / FullSnapshot pair",
            );
          this.db
            .prepare("INSERT INTO checkpoints VALUES(?,?,?,?)")
            .run(id, e.seq, e.tMs, JSON.stringify(state));
          hasPoint = true;
        } else if (e.kind === "rrweb" && e.event.type === 2) {
          if (
            i === 0 ||
            fresh[i - 1].kind !== "rrweb" ||
            fresh[i - 1].event.type !== 4
          )
            throw new HttpError(400, "Unpaired snapshot");
        } else if (!hasPoint)
          throw new HttpError(400, "First events must be a checkpoint");
        insert.run(id, e.seq, e.tMs, e.kind, JSON.stringify(e.event));
        this.applySide(state, e);
      }
      this.db
        .prepare(
          "UPDATE sessions SET last_seq=?,duration_ms=?,last_seen_at_ms=? WHERE id=?",
        )
        .run(fresh.at(-1)!.seq, fresh.at(-1)!.tMs, Date.now(), id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return { session: this.session(id), events: fresh };
  }
  applySide(s: SideState, e: RecordedEvent) {
    if (e.kind === "cursor") s.cursor = e.event;
    if (e.kind === "request_start") s.requests.push(e);
    if (e.kind === "request_end")
      s.requests = s.requests.filter(
        (r) => r.event.requestId !== e.event.requestId,
      );
  }
  touch(id: string) {
    this.session(id);
    this.db
      .prepare("UPDATE sessions SET last_seen_at_ms=?,leave_at_ms=NULL WHERE id=?")
      .run(Date.now(), id);
  }
  end(id: string, duration: number) {
    const s = this.session(id);
    if (s.endedAtMs !== null) return s;
    this.db
      .prepare(
        "UPDATE sessions SET ended_at_ms=?,duration_ms=?,last_seen_at_ms=? WHERE id=?",
      )
      .run(Date.now(), Math.max(s.durationMs, duration), Date.now(), id);
    return this.session(id);
  }
  chunk(
    id: string,
    at: number,
    after?: number,
    through?: number,
  ): Chunk | null {
    const s = this.session(id);
    if (at > s.durationMs) throw new HttpError(416, "Beyond session");
    const cp: any = this.db
      .prepare(
        "SELECT * FROM checkpoints WHERE session_id=? AND t_ms<=? ORDER BY t_ms DESC,start_seq DESC LIMIT 1",
      )
      .get(id, at);
    if (!cp) return null;
    const boundary = through ?? s.lastSeq;
    if (boundary > s.lastSeq || boundary < cp.start_seq)
      throw new HttpError(400, "Invalid throughSeq");
    const next: any = this.db
      .prepare(
        "SELECT start_seq,t_ms FROM checkpoints WHERE session_id=? AND start_seq>? AND start_seq<=? ORDER BY start_seq LIMIT 1",
      )
      .get(id, cp.start_seq, boundary);
    const end = next ? next.start_seq - 1 : boundary;
    const start =
      after === undefined ? cp.start_seq : Math.max(cp.start_seq, after + 1);
    const events: RecordedEvent[] = [];
    let bytes = 0;
    for (const e of this.events(id, start, Math.min(end, start + 501))) {
      const n = Buffer.byteLength(JSON.stringify(e));
      const prev = events.at(-1);
      const pair = prev?.kind === "rrweb" && prev.event.type === 4;
      if (
        events.length &&
        !pair &&
        (events.length >= 500 || bytes + n > 512 * 1024)
      )
        break;
      events.push(e);
      bytes += n;
    }
    const last = events.at(-1)?.seq ?? after ?? cp.start_seq - 1;
    return {
      startSeq: cp.start_seq,
      startMs: cp.t_ms,
      endSeqExclusive: next?.start_seq ?? null,
      endMsExclusive: next?.t_ms ?? null,
      throughSeq: boundary,
      sideState: JSON.parse(cp.side_state),
      events,
      nextAfterSeq: last < end ? last : null,
    };
  }
  createAdmin(tokenHash: string, expiresAtMs: number) {
    this.db
      .prepare("DELETE FROM admin_sessions WHERE expires_at_ms<?")
      .run(Date.now());
    this.db
      .prepare("INSERT INTO admin_sessions VALUES(?,?)")
      .run(tokenHash, expiresAtMs);
  }
  adminExpires(tokenHash: string) {
    return Number(
      (
        this.db
          .prepare(
            "SELECT expires_at_ms FROM admin_sessions WHERE token_hash=?",
          )
          .get(tokenHash) as any
      )?.expires_at_ms ?? 0,
    );
  }
  deleteAdmin(tokenHash: string) {
    this.db
      .prepare("DELETE FROM admin_sessions WHERE token_hash=?")
      .run(tokenHash);
  }
  close() {
    this.db.close();
  }
}
