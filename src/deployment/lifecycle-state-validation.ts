import * as path from 'node:path';
import type { LifecycleContext, LifecycleReceipt } from './lifecycle-state-types.js';

export type LifecycleHeader = { schemaVersion: '1.0'; context: LifecycleContext };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  return (
    required.every((key) => key in value) && Object.keys(value).every((key) => [...required, ...optional].includes(key))
  );
}

export function validateLifecycleContext(value: unknown): asserts value is LifecycleContext {
  if (
    !isRecord(value) ||
    !exactKeys(value, ['projectRoot', 'orgId', 'planFingerprint']) ||
    typeof value.projectRoot !== 'string' ||
    !path.isAbsolute(value.projectRoot) ||
    typeof value.orgId !== 'string' ||
    !/^00D[A-Za-z0-9]{15}$/.test(value.orgId) ||
    typeof value.planFingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.planFingerprint)
  )
    throw new Error('Invalid lifecycle context.');
}

export function validateLifecycleReceipt(value: unknown): asserts value is LifecycleReceipt {
  if (
    !isRecord(value) ||
    !exactKeys(value, ['key', 'status'], ['publishedVersion']) ||
    typeof value.key !== 'string' ||
    !/^\d+:\d+$/.test(value.key) ||
    value.key.length > 64 ||
    typeof value.status !== 'string' ||
    !['started', 'succeeded', 'failed'].includes(value.status) ||
    (value.publishedVersion !== undefined &&
      (value.status !== 'succeeded' ||
        typeof value.publishedVersion !== 'string' ||
        !/^[1-9]\d*$/.test(value.publishedVersion)))
  )
    throw new Error('Invalid lifecycle receipt.');
}

export function applyLifecycleReceipt(receipts: Map<string, LifecycleReceipt>, receipt: LifecycleReceipt): void {
  validateLifecycleReceipt(receipt);
  const previous = receipts.get(receipt.key)?.status;
  const valid = receipt.status === 'started' ? previous === undefined || previous === 'failed' : previous === 'started';
  if (!valid) throw new Error('Invalid lifecycle receipt transition.');
  receipts.set(receipt.key, Object.freeze({ ...receipt }));
}

export function parseLifecycleJournal(contents: string, expected: LifecycleContext): Map<string, LifecycleReceipt> {
  if (!contents.endsWith('\n')) throw new Error('Lifecycle journal is incomplete; reconcile before resuming.');
  const lines = contents.slice(0, -1).split('\n');
  let records: unknown[];
  try {
    records = lines.map((line) => JSON.parse(line) as unknown);
  } catch {
    throw new Error('Lifecycle journal is corrupt; reconcile before resuming.');
  }
  const header = records.shift();
  if (!isRecord(header) || !exactKeys(header, ['schemaVersion', 'context']) || header.schemaVersion !== '1.0')
    throw new Error('Unsupported lifecycle journal schema.');
  validateLifecycleContext(header.context);
  const context = header.context;
  if (
    Object.keys(expected).some(
      (key) => expected[key as keyof LifecycleContext] !== context[key as keyof LifecycleContext]
    )
  )
    throw new Error('Lifecycle state does not match the project, target org or plan/source fingerprint.');
  const receipts = new Map<string, LifecycleReceipt>();
  for (const record of records) {
    validateLifecycleReceipt(record);
    applyLifecycleReceipt(receipts, record);
  }
  return receipts;
}
