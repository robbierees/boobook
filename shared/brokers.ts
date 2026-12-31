// What the server tells the screen about drop-in broker connections and their check.
export interface BrokerView { id: string; mine: boolean; name: string; about: string; by?: string; docs?: string; orders: boolean; /** when it passed the order test (Unix seconds) */ passed?: number; ready: boolean; fault?: string;
  keys: { id: string; label: string; hint?: string; secret: boolean; optional?: boolean; options?: string[]; saved: boolean; choice?: string }[] }
export interface BrokerCheckItem { id: string; name: string; state: 'ok' | 'warn' | 'bad'; detail: string; fix?: string }
export interface BrokerCheck { id: string; kind: 'read' | 'orders'; running: boolean; at: number; items: BrokerCheckItem[]; /** the plain answer, once it has finished */ verdict?: 'pass' | 'fail'; summary?: string }
