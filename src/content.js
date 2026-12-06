export async function loadSite() {
  const res = await fetch(new URL('../content/site.json', import.meta.url));
  if (!res.ok) throw new Error('content');
  return res.json();
}
