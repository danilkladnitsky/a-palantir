import {createHmac,timingSafeEqual} from 'node:crypto';
export function videoShareToken(id:string){const secret=process.env.VIDEO_SHARE_SECRET??process.env.AI_WORKER_SECRET;if(!secret)return null;return createHmac('sha256',secret).update('session-video:'+id).digest('base64url');}
export function validVideoShare(id:string,value:string){const expected=videoShareToken(id);return !!expected&&value.length===expected.length&&timingSafeEqual(Buffer.from(expected),Buffer.from(value));}
export function videoWatchUrl(id:string,origin:string){const token=videoShareToken(id);return token&&process.env.VIDEO_STORAGE_EMAIL?`${origin}/api/sessions/${id}/video/watch?token=${token}`:null;}

export function breakdownShareToken(id:string){return videoShareToken('breakdown:'+id);}
export function validBreakdownShare(id:string,value:string){const expected=breakdownShareToken(id);return !!expected&&value.length===expected.length&&timingSafeEqual(Buffer.from(expected),Buffer.from(value));}
export function breakdownWatchUrl(id:string,origin:string){const token=breakdownShareToken(id);return token&&process.env.VIDEO_STORAGE_EMAIL?`${origin}/api/sessions/${id}/breakdown/watch?token=${token}`:null;}
