export type Severity='info'|'low'|'medium'|'high'|'critical';
export type IncidentCategory='frontend'|'backend'|'network'|'business_logic'|'performance'|'ux'|'unknown';
export interface Incident {
 title:string;description:string;severity:Severity;category:IncidentCategory;startedAtMs:number;endedAtMs:number|null;userImpact:string;
 rootCause:{hypothesis:string|null;confidence:'low'|'medium'|'high'};
 technicalDetails:{requestId?:string|null;endpoint?:string|null;method?:string|null;statusCode?:number|null;durationMs?:number|null;requestBody?:unknown;responseBody?:unknown;errorMessage?:string|null;stackTrace?:string|null};
 evidence:{seq:number;tMs:number;description:string}[];recommendations:string[];
}
export interface SessionAnalysis {
 sessionId:string;summary:string;overallSeverity:Severity;userJourney:{tMs:number;description:string;eventSeqs:number[]}[];incidents:Incident[];
 statistics:{totalRequests:number;failedRequests:number;consoleErrors:number;detectedIncidents:number};recommendations:string[];limitations:string[];
}
export interface AnalysisJob {
 id:string;sessionId:string;status:'queued'|'running'|'completed'|'failed';model:string;promptVersion:string;analyzedThroughSeq:number;generation:number;
 result:SessionAnalysis|null;errorMessage:string|null;inputTokens:number;outputTokens:number;estimatedCostUsd:number|null;durationMs:number;createdAt:number;completedAt:number|null;
 completedParts:number;totalParts:number;
}
export interface StoredIncident extends Incident {
 id:string;sessionId:string;analysisId:string;generation:number;occurredAtMs:number;createdAt:number;updatedAt:number;
 screenshotAvailable:boolean;screenshotAtMs:number|null;screenshotIsFallback:boolean;screenshotError:string|null;
 notificationStatus:'pending'|'sending'|'sent'|'failed'|'not_configured';notificationError:string|null;telegramMessageId:number|null;
}
export const severityLabels:Record<Severity,string>={info:'Информация',low:'Низкая',medium:'Средняя',high:'Высокая',critical:'Критическая'};
export const categoryLabels:Record<IncidentCategory,string>={frontend:'Интерфейс',backend:'Сервер',network:'Сеть',business_logic:'Бизнес-логика',performance:'Производительность',ux:'Удобство использования',unknown:'Причина не установлена'};
export const analysisStatusLabels={queued:'В очереди',running:'Анализ выполняется',completed:'Анализ завершён',failed:'Ошибка анализа'};
