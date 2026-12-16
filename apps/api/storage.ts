import type {
  Session,
  RecordedEvent,
  Chunk,
  Checkpoint,
} from "../../packages/protocol/index.js";
type Maybe<T> = T | Promise<T>;
export interface Storage {
  raw(id: string): Maybe<{ write_hash: string } | undefined>;
  session(id: string): Maybe<Session>;
  checkpoints(id: string): Maybe<Checkpoint[]>;
  create(id: string, start: number, hash: string): Maybe<Session>;
  all(
    limit: number,
    cursor?: string,
  ): Maybe<{ items: Session[]; nextCursor: string | null }>;
  events(id: string, from: number, to: number): Maybe<RecordedEvent[]>;
  append(
    id: string,
    events: RecordedEvent[],
  ): Maybe<{ session: Session; events: RecordedEvent[] }>;
  touch(id: string): Maybe<void>;
  markLeave(id:string,at:number):Maybe<void>;
  finalizeLeave(id:string,at:number,duration:number):Maybe<Session|null>;
  end(id: string, duration: number): Maybe<Session>;
  chunk(
    id: string,
    at: number,
    after?: number,
    through?: number,
  ): Maybe<Chunk | null>;
  createAdmin(tokenHash: string, expiresAtMs: number): Maybe<void>;
  adminExpires(tokenHash: string): Maybe<number>;
  deleteAdmin(tokenHash: string): Maybe<void>;
  close(): Maybe<void>;
}
