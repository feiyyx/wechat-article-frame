import type { RecoverySnapshot } from './recovery-format';

export const recoveryDatabase = 'wechat-article-frame-recovery';
const storeName = 'snapshots';
const documentKeyIndex = 'documentKey';
const blockedUpgradeMessage =
	'本机恢复存储升级被旧版标签页阻塞。请先保存旧页中的编辑，再关闭旧页并重试。';
const blockedOpens = new WeakMap<IDBFactory, IDBOpenDBRequest>();

export class RecoveryStorageOpenError extends Error {}

async function transact<T>(
	mode: IDBTransactionMode,
	operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
	if (typeof indexedDB === 'undefined') {
		throw new RecoveryStorageOpenError('浏览器不支持 IndexedDB，本机恢复快照不可用。');
	}
	const factory = indexedDB;
	if (blockedOpens.has(factory)) {
		throw new RecoveryStorageOpenError(blockedUpgradeMessage);
	}
	return new Promise((resolve, reject) => {
		let database: IDBDatabase | undefined;
		let transaction: IDBTransaction | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let finished = false;
		function fail(error: Error) {
			if (finished) {
				return;
			}
			finished = true;
			clearTimeout(timer);
			try {
				transaction?.abort();
			} catch {
				/* The transaction may already have completed. */
			}
			database?.close();
			reject(error);
		}
		function storageError(message: string) {
			return database ? new Error(message) : new RecoveryStorageOpenError(message);
		}
		function unavailable() {
			const message =
				mode === 'readonly'
					? '本机恢复存储不可用，请重试读取本机快照。'
					: '本机恢复存储不可用或空间不足，请手动保存服务器草稿或下载正文备份。';
			fail(storageError(message));
		}
		function startTimeout() {
			clearTimeout(timer);
			timer = setTimeout(() => {
				const message =
					!database && blockedOpens.has(factory)
						? blockedUpgradeMessage
						: '本机恢复存储操作超时，请重试或下载正文备份。';
				fail(storageError(message));
			}, 3000);
		}
		startTimeout();
		let opening: IDBOpenDBRequest;
		try {
			opening = factory.open(recoveryDatabase, 2);
		} catch {
			unavailable();
			return;
		}
		function clearBlockedOpen() {
			if (blockedOpens.get(factory) === opening) {
				blockedOpens.delete(factory);
			}
		}
		opening.onupgradeneeded = () => {
			clearBlockedOpen();
			const upgrade = opening.transaction!;
			// A blocked or timed-out open can still reach this callback after it fails.
			if (finished) {
				upgrade.abort();
				return;
			}
			// Backfilling the index can outlast the ordinary open and transaction timeouts.
			clearTimeout(timer);
			const db = opening.result;
			const store = db.objectStoreNames.contains(storeName)
				? upgrade.objectStore(storeName)
				: db.createObjectStore(storeName, { keyPath: 'id' });
			store.createIndex(documentKeyIndex, 'documentKey', { unique: false });
		};
		opening.onerror = () => {
			clearBlockedOpen();
			unavailable();
		};
		opening.onblocked = () => {
			// IndexedDB keeps this request queued even after the caller sees an error.
			blockedOpens.set(factory, opening);
			fail(new RecoveryStorageOpenError(blockedUpgradeMessage));
		};
		opening.onsuccess = () => {
			clearBlockedOpen();
			database = opening.result;
			if (finished) {
				database.close();
				return;
			}
			database.onversionchange = () => {
				database?.close();
			};
			startTimeout();
			try {
				transaction = database.transaction(storeName, mode, { durability: 'strict' });
				const request = operation(transaction.objectStore(storeName));
				transaction.onabort = unavailable;
				transaction.onerror = unavailable;
				transaction.oncomplete = () => {
					if (finished) {
						return;
					}
					finished = true;
					clearTimeout(timer);
					database?.close();
					resolve(request.result);
				};
			} catch {
				unavailable();
			}
		};
	});
}
export async function writeRecovery(snapshot: RecoverySnapshot): Promise<void> {
	const { parseRecovery } = await import('./recovery-format');
	const valid = parseRecovery(snapshot);
	await transact('readwrite', (store) => {
		return store.put(valid);
	});
}
export async function listRecovery(
	documentKey?: string,
): Promise<{ snapshots: RecoverySnapshot[]; issues: string[] }> {
	const { parseRecovery } = await import('./recovery-format');
	const records: unknown[] = await transact('readonly', (store) => {
		return documentKey === undefined
			? store.getAll()
			: store.index(documentKeyIndex).getAll(documentKey);
	});
	const snapshots: RecoverySnapshot[] = [];
	const issues: string[] = [];
	for (const record of records) {
		try {
			snapshots.push(parseRecovery(record));
		} catch {
			issues.push('一份本机恢复快照损坏或版本不受支持，已保留原数据。');
		}
	}
	snapshots.sort((a, b) => {
		return b.savedAt.localeCompare(a.savedAt) || a.id.localeCompare(b.id);
	});
	return { snapshots, issues };
}
export async function removeRecovery(id: string): Promise<void> {
	await transact('readwrite', (store) => {
		return store.delete(id);
	});
}
