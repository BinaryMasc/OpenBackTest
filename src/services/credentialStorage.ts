const DATABASE_NAME = 'openbacktest-secure-storage';
// Named after its first user. Renaming it would drop saved credentials.
const STORE_NAME = 'rithmic-credentials';

interface StoredCredentialRecord {
  id: string;
  key: CryptoKey;
  iv: number[];
  ciphertext: number[];
}

function assertSupportedStorage(): void {
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error('Secure browser credential storage is unavailable');
  }
}

function openDatabase(): Promise<IDBDatabase> {
  assertSupportedStorage();

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open secure credential storage'));
  });
}

function readRecord(database: IDBDatabase, recordId: string): Promise<StoredCredentialRecord | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(recordId) as IDBRequest<StoredCredentialRecord | undefined>;
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not read secure credential storage'));
  });
}

function writeRecord(database: IDBDatabase, record: StoredCredentialRecord): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not write secure credential storage'));
    transaction.objectStore(STORE_NAME).put(record);
  });
}

function deleteRecord(database: IDBDatabase, recordId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not clear secure credential storage'));
    transaction.objectStore(STORE_NAME).delete(recordId);
  });
}

/** Reads one encrypted record, or null when it is missing or unreadable. */
export async function loadCredentials(recordId: string): Promise<Record<string, unknown> | null> {
  let database: IDBDatabase | undefined;
  try {
    database = await openDatabase();
    const record = await readRecord(database, recordId);
    if (!record) return null;

    const plaintext = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
      record.key,
      new Uint8Array(record.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plaintext)) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    database?.close();
  }
}

export async function saveCredentials(recordId: string, credentials: object): Promise<boolean> {
  let database: IDBDatabase | undefined;
  try {
    database = await openDatabase();
    const previous = await readRecord(database, recordId);
    const key = previous?.key ?? await globalThis.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify(credentials));
    const ciphertext = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

    await writeRecord(database, {
      id: recordId,
      key,
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(ciphertext))
    });
    return true;
  } catch {
    return false;
  } finally {
    database?.close();
  }
}

export async function clearCredentials(recordId: string): Promise<boolean> {
  let database: IDBDatabase | undefined;
  try {
    database = await openDatabase();
    await deleteRecord(database, recordId);
    return true;
  } catch {
    return false;
  } finally {
    database?.close();
  }
}
