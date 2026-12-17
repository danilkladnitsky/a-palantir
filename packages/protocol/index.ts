export type Cursor = {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
};
export type NetworkStart = { requestId: string; method: string; path: string;stackTrace?:string };
export type NetworkEnd = {
  requestId: string;
  durationMs: number;
  status: number | null;
  outcome: "success" | "http_error" | "network_error" | "timeout" | "aborted";
  response?: { ok: boolean; code: string; message: string };
  responseReason?: string;
};
export type RecordedEvent = {
  seq: number;
  tMs: number;
  kind: "rrweb" | "cursor" | "request_start" | "request_end" | "semantic";
  event: any;
};
export type SideState = { cursor: Cursor | null; requests: RecordedEvent[] };
export type Checkpoint = { startSeq: number; tMs: number };
export type Session = {
  id: string;
  startedAtMs: number;
  lastSeenAtMs: number;
  endedAtMs: number | null;
  lastSeq: number;
  durationMs: number;
  status: "live" | "ended" | "disconnected";
  checkpoints?: Checkpoint[];
  analysisTitle?:string|null;analysisDescription?:string|null;analysisStatus?:string|null;incidentCount?:number;
};
export type Chunk = {
  startSeq: number;
  startMs: number;
  endSeqExclusive: number | null;
  endMsExclusive: number | null;
  throughSeq: number;
  sideState: SideState;
  events: RecordedEvent[];
  nextAfterSeq: number | null;
};
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
const integer = (v: any) => Number.isSafeInteger(v) && v >= 0;
export function validateBatch(value: any): RecordedEvent[] {
  if (
    !value ||
    !Array.isArray(value.events) ||
    !value.events.length ||
    value.events.length > 20000
  )
    throw new HttpError(400, "Invalid event batch");
  for (const e of value.events) {
    if (
      !e ||
      !integer(e.seq) ||
      e.seq < 1 ||
      !integer(e.tMs) ||
      !["rrweb", "cursor", "request_start", "request_end", "semantic"].includes(e.kind) ||
      !e.event ||
      typeof e.event !== "object"
    )
      throw new HttpError(400, "Invalid event");
    if(e.kind==='semantic'&&(!['navigation','click'].includes(e.event.type)||typeof e.event.path!=='string'||!e.event.path.startsWith('/demo')||e.event.path.includes('?')||e.event.path.includes('#')||(e.event.type==='click'&&(typeof e.event.label!=='string'||e.event.label.length>160||!['button','a','input','div','span'].includes(e.event.tag)))))throw new HttpError(400,'Неверное семантическое событие');
    if (
      e.kind === "rrweb" &&
      (!integer(e.event.type) || e.event.type > 6 || !e.event.data)
    )
      throw new HttpError(400, "Invalid rrweb event");
    if (
      e.kind === "cursor" &&
      (!["x", "y", "width", "height"].every((k) =>
        Number.isFinite(e.event[k]),
      ) ||
        e.event.width <= 0 ||
        e.event.height <= 0 ||
        typeof e.event.visible !== "boolean")
    )
      throw new HttpError(400, "Invalid cursor");
    if (
      e.kind.startsWith("request_") &&
      (typeof e.event.requestId !== "string" || e.event.requestId.length > 100)
    )
      throw new HttpError(400, "Invalid request id");
    if (
      e.kind === "request_start" &&
      (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(
        e.event.method,
      ) ||
        !["/api/demo/action","/api/demo/rings"].includes(e.event.path))
    )
      throw new HttpError(400, "Invalid request metadata");
    if(e.kind==='request_start'&&e.event.stackTrace!==undefined&&(typeof e.event.stackTrace!=='string'||e.event.stackTrace.length>6000))throw new HttpError(400,'Неверный стек вызова');
    if (
      e.kind === "request_end" &&
      (!integer(e.event.durationMs) ||
        ![
          "success",
          "http_error",
          "network_error",
          "timeout",
          "aborted",
        ].includes(e.event.outcome) ||
        (e.event.status !== null &&
          (!integer(e.event.status) ||
            e.event.status < 100 ||
            e.event.status > 599)) ||
        JSON.stringify(e.event.response || "").length > 4096)
    )
      throw new HttpError(400, "Invalid request result");
  }
  return value.events;
}
export const cleanPath = (raw: string) => {
  try {
    return new URL(raw, "http://localhost").pathname.replace(
      /[^/a-zA-Z0-9_.-]/g,
      "",
    );
  } catch {
    return "/";
  }
};
