const schema = `
  PRAGMA user_version = 1;
  CREATE TABLE prompts (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    tags TEXT NOT NULL,
    notes TEXT NOT NULL,
    favorite INTEGER NOT NULL CHECK (favorite IN (0, 1)),
    updated TEXT NOT NULL
  ) STRICT;
`;

export function list(db) {
  const statement = db.prepare('SELECT id, title, body, tags, notes, favorite, updated FROM prompts');
  const rows = [];
  try {
    while (statement.step()) {
      const row = statement.getAsObject();
      row.tags = JSON.parse(row.tags);
      rows.push(row);
    }
  } finally {
    statement.free();
  }
  return rows;
}

export function put(db, row) {
  db.run(`INSERT INTO prompts VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body,
      tags = excluded.tags, notes = excluded.notes, updated = excluded.updated`,
  [row.id, row.title, row.body, JSON.stringify(row.tags), row.notes, row.favorite, row.updated]);
}

function create(SQL) {
  const db = new SQL.Database();
  db.run(schema);
  return db;
}

export function cleanBackup(SQL, bytes) {
  const header = new TextDecoder().decode(bytes.subarray(0, 16));
  if (header !== 'SQLite format 3\0') throw new Error('無法辨識這個 SQLite 檔案。');
  const source = new SQL.Database(bytes);
  const clean = create(SQL);
  try {
    source.run('PRAGMA trusted_schema = OFF');
    const valid = source.exec('PRAGMA quick_check')[0]?.values[0]?.[0] === 'ok';
    const version = source.exec('PRAGMA user_version')[0]?.values[0]?.[0];
    const table = source.exec("SELECT name FROM pragma_table_list WHERE schema = 'main' AND name = 'prompts' AND type = 'table'");
    if (!valid || version !== 1 || !table.length) throw new Error('請選擇由提示詞筆記匯出的完整備份。');
    const ids = new Set();
    for (const row of list(source)) {
      if (ids.has(row.id) || ![row.id, row.title, row.body, row.notes, row.updated].every(value => typeof value === 'string')
        || !row.id || !row.title.trim() || !row.body.trim() || !Number.isFinite(Date.parse(row.updated))
        || ![0, 1].includes(row.favorite) || !Array.isArray(row.tags)
        || !row.tags.every(tag => typeof tag === 'string' && tag.trim())) {
        throw new Error('備份中的提示詞資料格式有誤。');
      }
      ids.add(row.id);
      put(clean, row);
    }
    return { bytes: clean.export(), count: ids.size };
  } finally {
    source.close();
    clean.close();
  }
}

export async function openStorage(SQL) {
  const disk = await new Promise((resolve, reject) => {
    const request = indexedDB.open(`prompt-notes:${location.pathname.replace(/index\.html$/, '').replace(/\/?$/, '/')}`, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sqlite');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  // Read and update the latest snapshot in a single transaction across tabs.
  function access(mode, operation) {
    return new Promise((resolve, reject) => {
      const transaction = disk.transaction('sqlite', mode);
      const store = transaction.objectStore('sqlite');
      const request = store.get('library');
      let result;
      let failure;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure || transaction.error);
      request.onsuccess = () => {
        let db;
        try {
          db = request.result ? new SQL.Database(request.result) : create(SQL);
          result = operation(db, store);
        } catch (error) {
          failure = error;
          transaction.abort();
        } finally {
          db?.close();
        }
      };
    });
  }

  return {
    read: () => access('readonly', db => list(db)),
    export: () => access('readonly', db => db.export()),
    change: operation => access('readwrite', (db, store) => {
      operation(db);
      store.put(db.export(), 'library');
      return list(db);
    }),
    restore: bytes => access('readwrite', (_db, store) => store.put(bytes, 'library')),
  };
}
