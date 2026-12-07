const SKY = {
  clear: ['#8eb4d4', '#141c30'],
  overcast: ['#a9b2b8', '#1a2330'],
  fog: ['#d9d4ca', '#4a4e4c'],
  rain: ['#667684', '#101820'],
};

export function kindFromCode(code) {
  if (code == null) return 'clear';
  if (code === 0 || code === 1) return 'clear';
  if (code === 2 || code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return 'rain';
  if (code >= 71 && code <= 77) return 'overcast';
  return 'clear';
}

export function parseWx(value) {
  switch (value) {
    case 'clear': return { kind: 'clear', night: false };
    case 'overcast': return { kind: 'overcast', night: false };
    case 'fog': return { kind: 'fog', night: false };
    case 'rain': return { kind: 'rain', night: false };
    case 'night': return { kind: 'clear', night: true };
    case 'rain-night': return { kind: 'rain', night: true };
    default: return null;
  }
}

export function guessWeather() {
  let hour = 15;
  try {
    hour = Number(new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(new Date()));
  } catch { /* keep afternoon */ }
  return { kind: 'clear', night: hour < 6 || hour >= 19 };
}

export async function fetchWeather(loc) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=weather_code,is_day&timezone=${encodeURIComponent(loc.timezone)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    return {
      kind: kindFromCode(data.current?.weather_code),
      night: data.current?.is_day === 0,
      code: data.current?.weather_code,
    };
  } finally {
    clearTimeout(timer);
  }
}

export { SKY };
