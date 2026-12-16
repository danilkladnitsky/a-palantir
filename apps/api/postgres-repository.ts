import postgres, { type Sql } from "postgres";
import { supabaseCa } from "./supabase-ca.js";
import { isDeepStrictEqual } from "node:util";
import {
  HttpError,
  type Session,
  type RecordedEvent,
  type Chunk,
  type SideState,
  type Checkpoint,
} from "../../packages/protocol/index.js";
import type { Storage } from "./storage.js";
type Row = Record<string, any>;
export class PostgresRepository implements Storage {
  sql: Sql;
  constructor(url: string, options: { ssl?: boolean } = {}) {
    this.sql = postgres(url, {
      max: 3,
      prepare: false,
      connect_timeout: 15,
      idle_timeout: 20,
      max_lifetime: 600,
      ssl:
        options.ssl === false
          ? false
          : {
              rejectUnauthorized: true,
              ca: process.env.PG_CA_CERT ?? supabaseCa,
            },
      onnotice: () => {},
    });
  }
  map(r: Row): Session {
    return {
      id: r.id,
      startedAtMs: Number(r.started_at_ms),
      lastSeenAtMs: Number(r.last_seen_at_ms),
      endedAtMs: r.ended_at_ms === null ? null : Number(r.ended_at_ms),
      lastSeq: Number(r.last_seq),
      durationMs: Number(r.duration_ms),
      status:
        r.ended_at_ms !== null
          ? "ended"
          : Date.now() - Number(r.last_seen_at_ms) < 30000
            ? "live"
            : "disconnected",
    };
  }
  async raw(id: string): Promise<(Row & { write_hash: string }) | undefined> {
    return (await this.sql`SELECT * FROM replay.sessions WHERE id=${id}`)[0] as
      (Row & { write_hash: string }) | undefined;
  }
  async session(id: string) {
    const r = await this.raw(id);
    if (!r) throw new HttpError(404, "Session not found");
    return this.map(r);
  }
  async checkpoints(id: string): Promise<Checkpoint[]> {
    return (
      await this
        .sql`SELECT start_seq,t_ms FROM replay.checkpoints WHERE session_id=${id} ORDER BY t_ms,start_seq`
    ).map((r) => ({ startSeq: Number(r.start_seq), tMs: Number(r.t_ms) }));
  }
  async create(id: string, start: number, hash: string) {
    await this
      .sql`INSERT INTO replay.sessions(id,started_at_ms,last_seen_at_ms,write_hash) VALUES(${id},${start},${Date.now()},${hash}) ON CONFLICT(id) DO NOTHING`;
    const r = (await this.raw(id))!;
    if (r.write_hash !== hash) throw new HttpError(403, "Writer denied");
    if (Number(r.started_at_ms) !== start)
      throw new HttpError(409, "Start time conflict");
    return this.map(r);
  }
  async all(limit: number, cursor?: string) {
    let time = Number.MAX_SAFE_INTEGER,
      id = "ffffffff-ffff-ffff-ffff-ffffffffffff";
    if (cursor) {
      try {
        [time, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
        if (!Number.isSafeInteger(time) || !/^[0-9a-f-]{36}$/i.test(id))
          throw 0;
      } catch {
        throw new HttpError(400, "Invalid cursor");
      }
    }
    const rows = await this
      .sql`SELECT * FROM replay.sessions WHERE (started_at_ms,id)<(${time},${id}::uuid) ORDER BY started_at_ms DESC,id DESC LIMIT ${limit + 1}`;
    const last = rows[Math.min(limit, rows.length) - 1];
    return {
      items: rows.slice(0, limit).map((r) => this.map(r)),
      nextCursor:
        rows.length > limit
          ? Buffer.from(
              JSON.stringify([Number(last.started_at_ms), last.id]),
            ).toString("base64url")
          : null,
    };
  }
  private mapEvents(rows: Row[]): RecordedEvent[] {
    return rows.map((r) => ({
      seq: Number(r.seq),
      tMs: Number(r.t_ms),
      kind: r.kind,
      event: r.payload,
    }));
  }
  async events(id: string, from: number, to: number) {
    return this.mapEvents(
      await this
        .sql`SELECT seq,t_ms,kind,payload FROM replay.events WHERE session_id=${id} AND seq>=${from} AND seq<=${to} ORDER BY seq`,
    );
  }
  side(state: SideState, e: RecordedEvent) {
    if (e.kind === "cursor") state.cursor = e.event;
    if (e.kind === "request_start") state.requests.push(e);
    if (e.kind === "request_end")
      state.requests = state.requests.filter(
        (r) => r.event.requestId !== e.event.requestId,
      );
  }
  async append(id: string, events: RecordedEvent[]) {
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      const rows =
        await tx`SELECT * FROM replay.sessions WHERE id=${id} FOR UPDATE`;
      if (!rows[0]) throw new HttpError(404, "Session not found");
      const s = this.map(rows[0]);
      const conflict = () =>
        new HttpError(409, "Sequence conflict", { expectedSeq: s.lastSeq + 1 });
      let prev = events[0].seq - 1,
        t = -1;
      for (const e of events) {
        if (e.seq !== prev + 1 || e.tMs < t) throw conflict();
        prev = e.seq;
        t = e.tMs;
      }
      const old = this.mapEvents(
        await tx`SELECT seq,t_ms,kind,payload FROM replay.events WHERE session_id=${id} AND seq>=${events[0].seq} AND seq<=${s.lastSeq} ORDER BY seq`,
      );
      for (const e of events.filter((e) => e.seq <= s.lastSeq)) {
        if (
          !isDeepStrictEqual(
            old.find((o) => o.seq === e.seq),
            e,
          )
        )
          throw conflict();
      }
      const fresh = events.filter((e) => e.seq > s.lastSeq);
      if (!fresh.length) return { session: s, events: [] };
      if (s.endedAtMs !== null) throw new HttpError(409, "Session ended");
      if (fresh[0].seq !== s.lastSeq + 1 || fresh[0].tMs < s.durationMs)
        throw conflict();
      const points =
        await tx`SELECT start_seq,side_state FROM replay.checkpoints WHERE session_id=${id} ORDER BY start_seq DESC LIMIT 1`;
      let hasPoint = points.length > 0;
      const state: SideState = points[0]
        ? structuredClone(points[0].side_state)
        : { cursor: null, requests: [] };
      const history = this.mapEvents(
        await tx`SELECT seq,t_ms,kind,payload FROM replay.events WHERE session_id=${id} AND seq>=${points[0] ? Number(points[0].start_seq) : 1} AND seq<=${s.lastSeq} AND kind <> 'rrweb' ORDER BY seq`,
      );
      for (const e of history) this.side(state, e);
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
          await tx`INSERT INTO replay.checkpoints(session_id,start_seq,t_ms,side_state) VALUES(${id},${e.seq},${e.tMs},${tx.json(state as any)})`;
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
        await tx`INSERT INTO replay.events(session_id,seq,t_ms,kind,payload) VALUES(${id},${e.seq},${e.tMs},${e.kind},${tx.json(e.event)})`;
        this.side(state, e);
      }
      const updated =
        await tx`UPDATE replay.sessions SET last_seq=${fresh.at(-1)!.seq},duration_ms=${fresh.at(-1)!.tMs},last_seen_at_ms=${Date.now()} WHERE id=${id} RETURNING *`;
      return { session: this.map(updated[0]), events: fresh };
    }) as Promise<{ session: Session; events: RecordedEvent[] }>;
  }
  async markLeave(id:string,at:number){await this.sql`UPDATE replay.sessions SET leave_at_ms=${at},last_seen_at_ms=${Date.now()} WHERE id=${id} AND ended_at_ms IS NULL`;}
  async finalizeLeave(id:string,at:number,duration:number){const rows=await this.sql`UPDATE replay.sessions SET ended_at_ms=${Date.now()},duration_ms=GREATEST(duration_ms,${duration}),leave_at_ms=NULL WHERE id=${id} AND leave_at_ms=${at} AND ended_at_ms IS NULL RETURNING *`;return rows[0]?this.map(rows[0]):null;}
  async touch(id: string) {
    await this.session(id);
    await this
      .sql`UPDATE replay.sessions SET last_seen_at_ms=${Date.now()},leave_at_ms=NULL WHERE id=${id}`;
  }
  async end(id: string, duration: number) {
    const rows = await this
      .sql`UPDATE replay.sessions SET ended_at_ms=${Date.now()},duration_ms=greatest(duration_ms,${duration}),last_seen_at_ms=${Date.now()} WHERE id=${id} AND ended_at_ms IS NULL RETURNING *`;
    return rows.length ? this.map(rows[0]) : this.session(id);
  }
  async chunk(
    id: string,
    at: number,
    after?: number,
    through?: number,
  ): Promise<Chunk | null> {
    const s = await this.session(id);
    if (at > s.durationMs) throw new HttpError(416, "Beyond session");
    const boundary = through ?? s.lastSeq;
    if (boundary > s.lastSeq) throw new HttpError(400, "Invalid throughSeq");
    const cp = (
      await this
        .sql`SELECT * FROM replay.checkpoints WHERE session_id=${id} AND t_ms<=${at} AND start_seq<=${boundary} ORDER BY t_ms DESC,start_seq DESC LIMIT 1`
    )[0];
    if (!cp) return null;
    const next = (
      await this
        .sql`SELECT start_seq,t_ms FROM replay.checkpoints WHERE session_id=${id} AND start_seq>${cp.start_seq} AND start_seq<=${boundary} ORDER BY start_seq LIMIT 1`
    )[0];
    const end = next ? Number(next.start_seq) - 1 : boundary;
    const start =
      after === undefined
        ? Number(cp.start_seq)
        : Math.max(Number(cp.start_seq), after + 1);
    const events: RecordedEvent[] = [];
    let bytes = 0;
    for (const e of await this.events(id, start, Math.min(end, start + 501))) {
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
    const last = events.at(-1)?.seq ?? after ?? Number(cp.start_seq) - 1;
    return {
      startSeq: Number(cp.start_seq),
      startMs: Number(cp.t_ms),
      endSeqExclusive: next ? Number(next.start_seq) : null,
      endMsExclusive: next ? Number(next.t_ms) : null,
      throughSeq: boundary,
      sideState: cp.side_state,
      events,
      nextAfterSeq: last < end ? last : null,
    };
  }
  async createAdmin(tokenHash: string, expiresAtMs: number) {
    await this
      .sql`DELETE FROM replay.admin_sessions WHERE expires_at_ms<${Date.now()}`;
    await this
      .sql`INSERT INTO replay.admin_sessions VALUES(${tokenHash},${expiresAtMs})`;
  }
  async adminExpires(tokenHash: string) {
    return Number(
      (
        await this
          .sql`SELECT expires_at_ms FROM replay.admin_sessions WHERE token_hash=${tokenHash}`
      )[0]?.expires_at_ms ?? 0,
    );
  }
  async deleteAdmin(tokenHash: string) {
    await this
      .sql`DELETE FROM replay.admin_sessions WHERE token_hash=${tokenHash}`;
  }
  async close() {
    await this.sql.end({ timeout: 5 });
  }
}
