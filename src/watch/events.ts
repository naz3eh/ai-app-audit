import type { PathClass } from './classify.js';

export type Severity = 'green' | 'yellow' | 'red';

export interface WatchEvent {
  seq: number;
  time: number;
  agentKey: string;
  agentName: string;
  rootPid: number;
  processName: string;
  pid: number;
  kind: 'file' | 'network' | 'lifecycle';
  severity: Severity;
  path?: string;
  pathClass?: PathClass;
  host?: string;
  port?: number;
  text: string;
}

const MAX_EVENTS = 2000;

export class EventLog {
  private events: WatchEvent[] = [];
  private nextSeq = 1;
  private listeners: Array<(event: WatchEvent) => void> = [];

  onEvent(listener: (event: WatchEvent) => void): void {
    this.listeners.push(listener);
  }

  offEvent(listener: (event: WatchEvent) => void): void {
    this.listeners = this.listeners.filter((l) => l !== listener);
  }

  push(event: Omit<WatchEvent, 'seq'>): WatchEvent {
    const full: WatchEvent = { ...event, seq: this.nextSeq };
    this.nextSeq += 1;
    this.events.push(full);
    if (this.events.length > MAX_EVENTS) {
      this.events.splice(0, this.events.length - MAX_EVENTS);
    }
    for (const listener of this.listeners) {
      listener(full);
    }
    return full;
  }

  all(): WatchEvent[] {
    return [...this.events];
  }

  forAgent(agentKey: string): WatchEvent[] {
    return this.events.filter((event) => event.agentKey === agentKey);
  }

  count(): number {
    return this.events.length;
  }
}
