import { cleanBackup, openStorage, put } from './database.js';
import { setupRepositories } from './repositories.js';

const $ = id => document.getElementById(id);
const form = $('promptForm');
const editor = $('editor');
const fields = form.elements;
const date = new Intl.DateTimeFormat('zh-TW');
const collator = new Intl.Collator('zh-TW', { numeric: true });
const comparison = {
  recent: (a, b) => Date.parse(b.updated) - Date.parse(a.updated),
  oldest: (a, b) => Date.parse(a.updated) - Date.parse(b.updated),
  title: (a, b) => collator.compare(a.title, b.title),
};
const updates = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`prompt-notes:${new URL('./', location.href)}`) : null;
let SQL;
let storage;
let refreshRepositories;
let rows = [];
let view = 'all';
const pages = { all: '全部提示詞', favorites: '我的收藏', github: 'GitHub 紀錄', backup: '資料備份' };
let activeTag = '';
let editing = null;
let busy = false;
let toastTimer;

function node(tag, value, css) {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (css) element.className = css;
  return element;
}

function button(value, action, css) {
  const element = node('button', value, css);
  element.type = 'button';
  element.onclick = action;
  return element;
}

function notify(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3800);
}

function switchView(next) {
  view = next;
  activeTag = '';
  $('pageTitle').textContent = pages[next];
  for (const id of Object.keys(pages)) {
    if (id === next) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  $('prompt-library').hidden = next === 'github' || next === 'backup';
  $('github-library').hidden = next !== 'github';
  $('backup-library').hidden = next !== 'backup';
  render();
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify('已複製提示詞');
  } catch {
    notify('剪貼簿無法使用，可開啟提示詞手動複製。');
  }
}

function card(row) {
  const element = node('article', '', 'card');
  const head = node('div', '', 'cardHead');
  const title = node('h3');
  title.append(button(row.title, () => edit(row), 'titleButton'));
  const star = button(row.favorite ? '★' : '☆', async () => {
    try {
      await change(db => db.run('UPDATE prompts SET favorite = 1 - favorite WHERE id = ?', [row.id]));
      const updated = rows.find(item => item.id === row.id);
      notify(updated?.favorite ? '已加入收藏' : '已取消收藏');
    } catch {
      notify('變更收藏失敗，請再試一次。');
    }
  }, 'icon');
  star.setAttribute('aria-label', `收藏「${row.title}」`);
  star.setAttribute('aria-pressed', Boolean(row.favorite));
  head.append(title, star);
  element.append(head, node('p', row.body, 'excerpt'));
  if (row.tags.length) {
    const chips = node('div', '', 'chips');
    chips.append(...row.tags.map(tag => node('span', tag)));
    element.append(chips);
  }
  const time = node('time', `更新於 ${date.format(new Date(row.updated))}`);
  time.dateTime = row.updated;
  const foot = node('div', '', 'cardFoot');
  foot.append(time, button('複製', () => copy(row.body)));
  element.append(foot);
  return element;
}

function render() {
  const favorites = rows.filter(row => row.favorite);
  const scoped = view === 'favorites' ? favorites : rows;
  const tags = [...new Set(scoped.flatMap(row => row.tags))].sort(collator.compare);
  if (!tags.includes(activeTag)) activeTag = '';
  $('total').textContent = rows.length;
  $('starCount').textContent = favorites.length;
  $('viewTitle').textContent = activeTag || '提示詞清單';
  $('tags').replaceChildren(...tags.map(tag => {
    const filter = button(tag, () => { activeTag = activeTag === tag ? '' : tag; render(); });
    filter.setAttribute('aria-pressed', tag === activeTag);
    return filter;
  }));
  if (!tags.length) $('tags').append(node('p', '目前沒有標籤'));
  const terms = $('search').value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const visible = scoped.filter(row => {
    const text = [row.title, row.body, ...row.tags, row.notes].join('\n').toLocaleLowerCase();
    return (!activeTag || row.tags.includes(activeTag)) && terms.every(term => text.includes(term));
  }).sort(comparison[$('sort').value]);
  $('count').textContent = `${visible.length} 筆`;
  $('cards').replaceChildren(...visible.map(card));
  if (visible.length) return;

  const empty = node('div', '', 'empty');
  if (!rows.length && !terms.length && view === 'all') {
    const mark = node('span', '✳', 'mark');
    mark.setAttribute('aria-hidden', 'true');
    empty.append(mark, node('strong', '還沒有提示詞'), node('p', '先把一段想再用的提示詞存下來。'),
      button('新增第一則提示詞', () => edit(), 'primary'));
  } else {
    empty.append(node('strong', terms.length ? '找不到符合的提示詞' : '目前沒有收藏'),
      node('p', terms.length ? '試試其他關鍵字或取消標籤篩選。' : '點一下提示詞旁的星號，即可加入收藏。'));
  }
  $('cards').append(empty);
}

function edit(row) {
  if (editor.open) return;
  editing = row || null;
  form.reset();
  $('formError').hidden = true;
  $('editorTitle').textContent = row ? '編輯提示詞' : '新增提示詞';
  $('delete').hidden = !row;
  fields.title.value = row?.title || '';
  fields.body.value = row?.body || '';
  fields.tags.value = row?.tags.join(', ') || '';
  fields.notes.value = row?.notes || '';
  editor.showModal();
  fields.title.focus();
}

function showFormError(message) {
  $('formError').textContent = message;
  $('formError').hidden = false;
}

function setBusy(value) {
  busy = value;
  for (const id of ['save', 'delete', 'closeEditor', 'cancel']) $(id).disabled = value;
}

async function change(operation) {
  rows = await storage.change(operation);
  updates?.postMessage('saved');
  render();
}

form.onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  const title = fields.title.value.trim();
  const body = fields.body.value;
  if (!title || !body.trim()) {
    showFormError('請輸入標題與提示詞全文。');
    return;
  }
  const row = {
    id: editing?.id || crypto.randomUUID(), title, body,
    tags: [...new Set(fields.tags.value.split(/[,、，]/).map(tag => tag.trim()).filter(Boolean))],
    notes: fields.notes.value, favorite: editing?.favorite || 0, updated: new Date().toISOString(),
  };
  setBusy(true);
  try {
    await change(db => {
      if (editing && !db.exec('SELECT id FROM prompts WHERE id = ?', [row.id]).length) {
        throw new Error('這則提示詞已在另一個分頁刪除，請重新新增。');
      }
      put(db, row);
    });
    if (!editing) {
      $('search').value = '';
      switchView('all');
    }
    editor.close();
    notify('已儲存提示詞');
  } catch (error) {
    showFormError(error.message.startsWith('這則') ? error.message : '儲存失敗，請確認瀏覽器有可用的儲存空間。');
  } finally {
    setBusy(false);
  }
};

$('delete').onclick = async () => {
  if (!editing || busy || !confirm(`要刪除「${editing.title}」嗎？`)) return;
  setBusy(true);
  try {
    await change(db => db.run('DELETE FROM prompts WHERE id = ?', [editing.id]));
    editor.close();
    notify('已刪除提示詞');
  } catch {
    showFormError('刪除失敗，請再試一次。');
  } finally {
    setBusy(false);
  }
};

$('export').onclick = async () => {
  try {
    const bytes = await storage.export();
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.sqlite3' }));
    const link = node('a');
    link.href = url;
    link.download = `prompt-notes-${new Date().toISOString().slice(0, 10)}.sqlite`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('已下載 SQLite 備份');
  } catch {
    notify('匯出失敗，請再試一次。');
  }
};

$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  $('import').disabled = true;
  try {
    const backup = cleanBackup(SQL, new Uint8Array(await file.arrayBuffer()));
    if (!confirm(`備份內有 ${backup.count} 則提示詞與 ${backup.repositoryCount} 筆 GitHub 紀錄。匯入會取代目前的所有資料，確定匯入嗎？`)) return;
    await storage.restore(backup.bytes);
    updates?.postMessage('saved');
    rows = await storage.read();
    $('search').value = '';
    render();
    await refreshRepositories();
    notify(`已匯入 ${backup.count} 則提示詞與 ${backup.repositoryCount} 筆 GitHub 紀錄`);
  } catch (error) {
    notify(/^[\u4e00-\u9fff]/.test(error.message) ? error.message : '無法匯入，請選擇有效的提示詞筆記備份。');
  } finally {
    $('import').disabled = false;
  }
};

$('closeEditor').onclick = $('cancel').onclick = () => editor.close();
editor.oncancel = event => { if (busy) event.preventDefault(); };
$('add').onclick = () => edit();
$('all').onclick = () => switchView('all');
$('favorites').onclick = () => switchView('favorites');
$('github').onclick = () => switchView('github');
$('backup').onclick = () => switchView('backup');
$('search').oninput = $('sort').onchange = render;

try {
  SQL = await window.initSqlJs({ locateFile: filename => new URL(`./vendor/${filename}`, import.meta.url).href });
  storage = await openStorage(SQL);
  rows = await storage.read();
  refreshRepositories = setupRepositories({ storage, change, node, button, notify });
  await refreshRepositories();
  if (updates) updates.onmessage = async () => {
    try {
      rows = await storage.read();
      render();
      await refreshRepositories();
    } catch {
      notify('無法重新讀取資料，請重新整理頁面。');
    }
  };
  for (const id of ['add', 'all', 'favorites', 'github', 'backup', 'export', 'import', 'search', 'sort', 'addRepository']) $(id).disabled = false;
  document.querySelector('.storage').classList.add('ready');
  render();
} catch {
  const error = node('div', '', 'empty');
  error.append(node('strong', '無法開啟 SQLite 資料庫'),
    node('p', '請透過網站網址開啟此頁，並確認瀏覽器允許網站儲存資料。'),
    button('重新載入', () => location.reload()));
  $('cards').replaceChildren(error);
}
