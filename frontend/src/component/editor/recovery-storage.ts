import type { RecoverySnapshot } from './recovery-format';

export const recoveryDatabase = 'wechat-article-frame-recovery';
const storeName = 'snapshots';

async function transact<T>(
	mode: IDBTransactionMode,
	operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
	if (typeof indexedDB === 'undefined') {
		throw new Error('浏览器不支持 IndexedDB，本机恢复快照不可用。');
	}
	return new Promise((resolve, reject) => {
		let database: IDBDatabase | undefined;
		let transaction: IDBTransaction | undefined;
		let expired = false;
		function fail() {
			if (expired) {
				return;
			}
			expired = true;
			clearTimeout(timer);
			try {
				transaction?.abort();
			} catch {
				/* The transaction may already have completed. */
			}
			database?.close();
			reject(new Error('本机恢复存储不可用或空间不足，请手动保存服务器草稿或下载正文备份。'));
		}
		const timer = setTimeout(() => {
			transaction?.abort();
			fail();
		}, 3000);
		let opening: IDBOpenDBRequest;
		try {
			opening = indexedDB.open(recoveryDatabase, 1);
		} catch {
			fail();
			return;
		}
		opening.onupgradeneeded = () => {
			if (!opening.result.objectStoreNames.contains(storeName)) {
				opening.result.createObjectStore(storeName, { keyPath: 'id' });
			}
		};
		opening.onerror = fail;
		opening.onblocked = fail;
		opening.onsuccess = () => {
			database = opening.result;
			if (expired) {
				database.close();
				return;
			}
			database.onversionchange = () => {
				database?.close();
			};
			try {
				transaction = database.transaction(storeName, mode, { durability: 'strict' });
				const request = operation(transaction.objectStore(storeName));
				transaction.onabort = fail;
				transaction.onerror = fail;
				transaction.oncomplete = () => {
					clearTimeout(timer);
					database?.close();
					if (!expired) {
						resolve(request.result);
					}
				};
			} catch {
				fail();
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
export async function listRecovery(): Promise<{ snapshots: RecoverySnapshot[]; issues: string[] }> {
	const { parseRecovery } = await import('./recovery-format');
	const records: unknown[] = await transact('readonly', (store) => {
		return store.getAll();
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
