/**
 * Unified Yjs module instance.
 *
 * Prevents the dual-package hazard (https://github.com/yjs/yjs/issues/438)
 * by ensuring both server ESM code and CommonJS dependencies (like y-websocket)
 * resolve to the exact same Yjs and awareness instances.
 */
import { createRequire } from 'node:module';
import type * as YjsTypes from 'yjs';
import type * as AwarenessTypes from 'y-protocols/awareness';

const require = createRequire(import.meta.url);

export const Y: typeof YjsTypes = require('yjs');
export namespace Y {
  export type Doc = YjsTypes.Doc;
  export type Text = YjsTypes.Text;
  export type Map<T> = YjsTypes.Map<T>;
  export type Array<T> = YjsTypes.Array<T>;
  export type Transaction = YjsTypes.Transaction;
  export type YTextEvent = YjsTypes.YTextEvent;
}

export const awarenessProtocol: typeof AwarenessTypes = require('y-protocols/awareness');
export namespace awarenessProtocol {
  export type Awareness = AwarenessTypes.Awareness;
}

export default Y;
