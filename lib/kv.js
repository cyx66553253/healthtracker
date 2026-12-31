// Tiny Upstash Redis client over its REST API (no package needed).
//
// Vercel's Upstash integration sets KV_REST_API_URL and KV_REST_API_TOKEN
// (UPSTASH_REDIS_REST_URL / _TOKEN are accepted too). Without them, local
// development falls back to an in-memory store; on Vercel that is an error.

const memory = { strings: new Map(), sets: new Map() };

const restUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const restToken = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const kvConfigured = () => Boolean(restUrl() && restToken());

// Runs commands in one round trip and returns their results in order.
// kv(['GET', 'a'], ['SET', 'b', '1'])
export async function kv(...commands) {
  if (!kvConfigured()) {
    if (process.env.VERCEL) throw new Error('KV is not configured');
    return commands.map(runInMemory);
  }
  const res = await fetch(`${restUrl()}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${restToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(8000),
  });
  const out = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(out)) throw new Error(`KV error ${res.status}`);
  return out.map((r) => {
    if (r?.error) throw new Error(`KV: ${r.error}`);
    return r?.result ?? null;
  });
}

function runInMemory([cmd, key, ...args]) {
  const { strings, sets } = memory;
  switch (String(cmd).toUpperCase()) {
    case 'GET':
      return strings.get(key) ?? null;
    case 'SET':
      strings.set(key, String(args[0]));
      return 'OK';
    case 'DEL':
      return Number(strings.delete(key)) + Number(sets.delete(key));
    case 'SADD': {
      const s = sets.get(key) ?? new Set();
      sets.set(key, s);
      const before = s.size;
      args.forEach((a) => s.add(String(a)));
      return s.size - before;
    }
    case 'SREM': {
      const s = sets.get(key);
      if (!s) return 0;
      let n = 0;
      args.forEach((a) => (n += Number(s.delete(String(a)))));
      return n;
    }
    case 'SMEMBERS':
      return [...(sets.get(key) ?? [])];
    case 'SCARD':
      return sets.get(key)?.size ?? 0;
    default:
      throw new Error(`in-memory KV: ${cmd} not supported`);
  }
}
