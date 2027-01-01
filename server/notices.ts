// In-app notifications: the same messages the phone gets, kept in a short list so nothing is missed while the app is closed.
// They are written down whether or not phone notifications are switched on.
import { randomUUID } from 'node:crypto';
import type { Notice, NoticeGo, NoticeSee } from '../shared/types';
import { load, save } from './store';

export const NOTICES_KEPT = 100;
interface File { list: Notice[]; keys: string[]; seenAt: number }

export class Notices {
  private f: File = load<File>('notices', { list: [], keys: [], seenAt: 0 });
  /** told of every new notice, and (with null) when the list was read or cleared on another screen */
  onChange: ((n: Notice | null) => void) | null = null;
  /** The same key never makes a second notice. */
  add(title: string, body: string, key?: string, urgent = false, go?: NoticeGo, now = Date.now(), see?: NoticeSee[], page?: Notice['page']): Notice | null {
    if (key && this.f.keys.includes(key)) return null;
    const n: Notice = { id: randomUUID(), time: now, title: title.slice(0, 200), body: body.slice(0, 2000), ...(urgent ? { urgent: true } : {}), ...(go ? { go } : {}), ...(see?.length ? { see } : {}), ...(page ? { page } : {}) };
    if (key) this.f.keys = [...this.f.keys, key].slice(-500);
    this.f.list = [n, ...this.f.list].slice(0, NOTICES_KEPT);
    save('notices', this.f); this.onChange?.(n);
    return n;
  }
  view() { return { list: this.f.list, seenAt: this.f.seenAt }; }
  /** Marks everything up to now as read. */
  seen(now = Date.now()) { this.f.seenAt = Math.max(now, this.f.list[0]?.time ?? 0); save('notices', this.f); this.onChange?.(null); }
  clear() { this.f.list = []; this.seen(); }
}

/** A tap on the phone message opens the app at this notice. Only its random id is in the link: no market, no prices. */
export const noticeLink = (host: string | undefined, id: string) => (host ? `https://${host}/?n=${id}` : undefined);
export const isNoticeId = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
