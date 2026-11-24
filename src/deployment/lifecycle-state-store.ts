import { constants } from 'node:fs';
import { lstat, open, unlink, type FileHandle } from 'node:fs/promises';
import { resolveLifecycleFile, syncLifecycleParent, validateProjectPath } from './lifecycle-paths.js';
import {
  applyLifecycleReceipt,
  parseLifecycleJournal,
  validateLifecycleContext,
} from './lifecycle-state-validation.js';
import type {
  LifecycleContext,
  LifecycleReceipt,
  LifecycleStateOpenOptions,
  LifecycleStateSession,
} from './lifecycle-state-types.js';

export type {
  LifecycleContext,
  LifecycleReceipt,
  LifecycleStateSession,
  LifecycleStateOpenOptions,
} from './lifecycle-state-types.js';

export class LifecycleStateStore {
  public async open(options: LifecycleStateOpenOptions): Promise<LifecycleStateSession> {
    try {
      return await this.openValidated({ ...options, context: { ...options.context } });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code) throw new Error('Lifecycle state files could not be accessed safely.');
      throw error;
    }
  }

  private async openValidated(options: LifecycleStateOpenOptions): Promise<LifecycleStateSession> {
    validateLifecycleContext(options.context);
    const filePath = await resolveLifecycleFile(options.context.projectRoot, options.filePath);
    const lockPath = `${filePath}.lock`;
    await validateProjectPath(options.context.projectRoot, lockPath);
    let lock: FileHandle;
    try {
      lock = await open(
        lockPath,
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
        0o600
      );
    } catch {
      throw new Error(
        'Lifecycle state is locked or inaccessible; verify the prior process before removing a stale lock.'
      );
    }
    try {
      await lock.sync();
      const journal = await openJournal(filePath, options);
      return new JournalSession(journal.handle, lock, lockPath, options.context, journal.receipts);
    } catch (error) {
      await releaseLock(lock, lockPath);
      throw error;
    }
  }
}

async function openJournal(
  filePath: string,
  options: LifecycleStateOpenOptions
): Promise<{ handle: FileHandle; receipts: Map<string, LifecycleReceipt> }> {
  const flags = options.resume
    ? constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW
    : constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;
  let handle: FileHandle;
  try {
    handle = await open(filePath, flags, 0o600);
  } catch {
    throw new Error(
      options.resume
        ? 'Lifecycle state cannot be opened for resume.'
        : 'Lifecycle state already exists or cannot be created; use --resume for the same plan.'
    );
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile() || stats.nlink !== 1)
      throw new Error('Lifecycle state must be a regular file without hard links.');
    const receipts = options.resume
      ? parseLifecycleJournal(await handle.readFile('utf8'), options.context)
      : new Map<string, LifecycleReceipt>();
    if (!options.resume) {
      await handle.writeFile(`${JSON.stringify({ schemaVersion: '1.0', context: options.context })}\n`);
      await handle.sync();
      await syncLifecycleParent(filePath);
    }
    return { handle, receipts };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

class JournalSession implements LifecycleStateSession {
  public readonly context: LifecycleContext;
  private isClosed = false;
  private isWriting = false;
  private hasWriteFailure = false;

  public constructor(
    private readonly journal: FileHandle,
    private readonly lock: FileHandle,
    private readonly lockPath: string,
    context: LifecycleContext,
    private readonly storedReceipts: Map<string, LifecycleReceipt>
  ) {
    this.context = Object.freeze({ ...context });
  }

  public get receipts(): ReadonlyMap<string, LifecycleReceipt> {
    return new Map(this.storedReceipts);
  }

  public async started(key: string): Promise<void> {
    await this.append({ key, status: 'started' });
  }
  public async succeeded(key: string, publishedVersion?: string): Promise<void> {
    await this.append({ key, status: 'succeeded', ...(publishedVersion !== undefined ? { publishedVersion } : {}) });
  }
  public async failed(key: string): Promise<void> {
    await this.append({ key, status: 'failed' });
  }

  public async close(): Promise<void> {
    if (this.isClosed) return;
    if (this.isWriting) throw new Error('Cannot close lifecycle state while a receipt is being written.');
    this.isClosed = true;
    try {
      try {
        await this.journal.close();
      } finally {
        await releaseLock(this.lock, this.lockPath);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code)
        throw new Error('Lifecycle state could not be closed safely; verify the lock before resuming.');
      throw error;
    }
  }

  private async append(receipt: LifecycleReceipt): Promise<void> {
    if (this.isClosed || this.isWriting || this.hasWriteFailure)
      throw new Error('Lifecycle state session is not writable.');
    const updated = new Map(this.storedReceipts);
    applyLifecycleReceipt(updated, receipt);
    this.isWriting = true;
    try {
      await this.journal.writeFile(`${JSON.stringify(receipt)}\n`);
      await this.journal.sync();
      this.storedReceipts.set(receipt.key, updated.get(receipt.key)!);
    } catch {
      this.hasWriteFailure = true;
      throw new Error('Lifecycle receipt could not be persisted; reconcile the remote outcome before resuming.');
    } finally {
      this.isWriting = false;
    }
  }
}

async function releaseLock(handle: FileHandle, lockPath: string): Promise<void> {
  const owned = await handle.stat();
  try {
    const current = await lstat(lockPath);
    if (current.dev !== owned.dev || current.ino !== owned.ino || !current.isFile())
      throw new Error('Lifecycle lock ownership changed; refusing to remove it.');
    await unlink(lockPath);
  } finally {
    await handle.close();
  }
}
