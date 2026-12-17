import type {SessionAnalysis} from '../../../packages/protocol/analysis.js';
// Older reports already contain AI-authored summaries; derive a readable fallback
// until reanalysis produces the dedicated title and shortDescription fields.
export function visitMetadata(report:SessionAnalysis|null){if(!report)return {title:null,description:null};const summary=report.summary.replace(/\s+/g,' ').trim();const sentence=summary.split(/(?<=[.!?])\s+/)[0]??summary;return {title:report.title??((sentence.length>140?sentence.slice(0,137)+'…':sentence)||null),description:report.shortDescription??((summary.length>360?summary.slice(0,357)+'…':summary)||null)};}
