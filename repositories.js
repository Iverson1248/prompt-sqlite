import { putRepository } from './database.js';
import { fetchRepository, githubLink } from './github.js';

const $ = id => document.getElementById(id);

export function setupRepositories({ storage, change, node, button, notify }) {
  const editor = $('repositoryEditor');
  const form = $('repositoryForm');
  const fields = form.elements;
  const cards = $('repositoryCards');
  const counts = new Map();
  const number = new Intl.NumberFormat('zh-TW');
  let editing = null;
  let saving = false;
  let draft = 0;
  const key = link => `${link.owner}/${link.repo}`.toLowerCase();
  const label = link => counts.has(key(link)) ? `★ ${number.format(counts.get(key(link)))}` : '尚未查詢 Star';
  const errorText = error => /[\u4e00-\u9fff]/.test(error.message) ? error.message : '無法連線到 GitHub，請稍後再試。';

  function open(row) {
    editing = row || null;
    draft += 1;
    form.reset();
    for (const field of ['url', 'title', 'purpose', 'notes']) fields[field].value = row?.[field] || '';
    $('repositoryEditorTitle').textContent = row ? '編輯 GitHub 紀錄' : '新增 GitHub 紀錄';
    $('repositoryError').hidden = true;
    $('repositoryLookupStatus').textContent = '';
    $('lookupRepository').disabled = false;
    $('deleteRepository').hidden = !row;
    editor.showModal();
    fields.url.focus();
  }

  async function refresh() {
    const rows = await storage.readRepositories();
    cards.replaceChildren(...rows.map(row => {
      const link = githubLink(row.url);
      const card = node('article', '', 'card');
      const heading = node('div', '', 'cardHead');
      const title = node('h3', row.title);
      const anchor = node('a', row.url, 'repositoryLink');
      anchor.href = link.url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      heading.append(title);
      card.append(heading, anchor);
      if (row.purpose) card.append(node('p', row.purpose, 'repositoryNotes'));
      if (row.notes) card.append(node('p', row.notes, 'repositoryNotes'));
      const footer = node('div', '', 'cardFoot');
      const status = node('span', label(link));
      status.setAttribute('role', 'status');
      const actions = node('div', '', 'repositoryActions');
      const query = button('查詢 Star', async () => {
        query.disabled = true;
        status.textContent = '查詢中…';
        try {
          const result = await fetchRepository(link);
          counts.set(key(link), result.stars);
          status.textContent = label(link);
          query.textContent = '更新 Star';
        } catch (error) {
          status.textContent = counts.has(key(link)) ? `${label(link)}（更新失敗）` : errorText(error);
        } finally {
          query.disabled = false;
        }
      });
      if (counts.has(key(link))) query.textContent = '更新 Star';
      actions.append(query, button('編輯', () => open(row)));
      footer.append(status, actions);
      card.append(footer);
      return card;
    }));
    if (!rows.length) cards.append(node('p', '貼上 GitHub 儲存庫網址，記下它的用途。', 'empty'));
  }

  $('lookupRepository').onclick = async () => {
    const link = githubLink(fields.url.value.trim());
    const status = $('repositoryLookupStatus');
    if (!link) {
      status.textContent = '請輸入有效的 GitHub 儲存庫網址。';
      return;
    }
    const current = draft;
    const originalUrl = fields.url.value;
    const originalTitle = fields.title.value;
    $('lookupRepository').disabled = true;
    status.textContent = '查詢中…';
    try {
      const result = await fetchRepository(link);
      if (draft !== current || !editor.open || fields.url.value !== originalUrl) return;
      if (fields.title.value === originalTitle) fields.title.value = result.title;
      counts.set(key(link), result.stars);
      status.textContent = label(link);
    } catch (error) {
      if (draft === current && editor.open && fields.url.value === originalUrl) status.textContent = errorText(error);
    } finally {
      if (draft === current) $('lookupRepository').disabled = false;
    }
  };

  fields.url.oninput = () => { $('repositoryLookupStatus').textContent = ''; };
  $('cancelRepository').onclick = () => editor.close();
  editor.oncancel = event => { if (saving) event.preventDefault(); };

  async function save(operation, message) {
    saving = true;
    for (const id of ['saveRepository', 'cancelRepository', 'deleteRepository']) $(id).disabled = true;
    try {
      await change(operation);
      editor.close();
      notify(message);
      try {
        await refresh();
      } catch {
        notify('已儲存變更，請重新整理以更新清單。');
      }
    } catch {
      $('repositoryError').textContent = '無法儲存變更，請再試一次。';
      $('repositoryError').hidden = false;
    } finally {
      saving = false;
      for (const id of ['saveRepository', 'cancelRepository', 'deleteRepository']) $(id).disabled = false;
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (saving) return;
    const link = githubLink(fields.url.value.trim());
    if (!link) {
      $('repositoryError').textContent = '請輸入有效的 GitHub 儲存庫網址。';
      $('repositoryError').hidden = false;
      return;
    }
    const existing = editing?.id;
    const row = {
      id: existing || crypto.randomUUID(),
      title: fields.title.value.trim() || link.repo,
      url: link.url,
      purpose: fields.purpose.value.trim(),
      notes: fields.notes.value.trim(),
      updated: new Date().toISOString(),
    };
    return save(db => {
      if (existing && !db.exec('SELECT id FROM repositories WHERE id = ?', [existing]).length) throw new Error('Missing repository');
      putRepository(db, row);
    }, '已儲存 GitHub 紀錄');
  };

  $('deleteRepository').onclick = () => {
    if (saving || !editing || !confirm(`要刪除「${editing.title}」的 GitHub 紀錄嗎？`)) return;
    const id = editing.id;
    return save(db => db.run('DELETE FROM repositories WHERE id = ?', [id]), '已刪除 GitHub 紀錄');
  };
  $('addRepository').onclick = () => open();
  return refresh;
}
