export type LifecycleContext = {
  projectRoot: string;
  orgId: string;
  planFingerprint: string;
};

export type LifecycleReceipt = {
  key: string;
  status: 'started' | 'succeeded' | 'failed';
  publishedVersion?: string;
};

export type LifecycleStateSession = {
  readonly context: LifecycleContext;
  readonly receipts: ReadonlyMap<string, LifecycleReceipt>;
  started(key: string): Promise<void>;
  succeeded(key: string, publishedVersion?: string): Promise<void>;
  failed(key: string): Promise<void>;
  close(): Promise<void>;
};

export type LifecycleStateOpenOptions = {
  filePath: string;
  context: LifecycleContext;
  resume: boolean;
};
