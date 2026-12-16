const DB_NAME = 'exllamawebui'
const STORE = 'images'

function openDb(): Promise<IDBDatabase> {
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>()
  const req = indexedDB.open(DB_NAME, 1)
  req.onupgradeneeded = () => {
    if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' })
  }
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
  return promise
}

async function runTx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  const { promise, resolve, reject } = Promise.withResolvers<T>()
  const transaction = db.transaction(STORE, mode)
  const req = run(transaction.objectStore(STORE))
  transaction.oncomplete = () => db.close()
  transaction.onerror = () => {
    db.close()
    reject(transaction.error)
  }
  transaction.onabort = () => {
    db.close()
    reject(transaction.error)
  }
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => {
    db.close()
    reject(req.error)
  }
  return promise
}

export async function putImage(id: string, dataUrl: string): Promise<void> {
  await runTx('readwrite', (store) => store.put({ id, dataUrl }))
}

export async function getImage(id: string): Promise<string | undefined> {
  const row = await runTx<{ id: string; dataUrl: string } | undefined>('readonly', (store) => store.get(id))
  return row?.dataUrl
}

export async function deleteImage(id: string): Promise<void> {
  await runTx('readwrite', (store) => store.delete(id))
}
