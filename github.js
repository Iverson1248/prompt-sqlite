export function githubLink(value) {
  try {
    const url = new URL(value);
    const match = url.pathname.match(/^\/([\w-]+)\/([\w.-]+)(?:\/|$)/);
    if (url.origin !== 'https://github.com' || url.username || url.password || !match) return null;
    const [, owner, name] = match;
    const repo = name.replace(/\.git$/i, '');
    return repo ? { url: url.href, owner, repo } : null;
  } catch {
    return null;
  }
}

export async function fetchRepository(link) {
  const endpoint = `https://api.github.com/repos/${link.owner}/${link.repo}`;
  const response = await fetch(endpoint, {
    credentials: 'omit',
    cache: 'no-cache',
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 403 || response.status === 429) throw new Error('GitHub 暫時限制查詢，請稍後再試。');
  if (response.status === 404) throw new Error('GitHub 查無公開儲存庫。');
  if (!response.ok) throw new Error('GitHub 暫時無法提供資料。');
  const data = await response.json();
  if (typeof data.name !== 'string' || !Number.isSafeInteger(data.stargazers_count) || data.stargazers_count < 0) {
    throw new Error('GitHub 回傳的資料格式有誤。');
  }
  return { title: data.name, stars: data.stargazers_count };
}
