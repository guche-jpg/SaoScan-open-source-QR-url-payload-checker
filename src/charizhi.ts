export interface ShellEvent {
  event_id: string;
  observed_at: string;
  raw_payload: string;
  parsed: { host: string | null };
}

export function parseGatewayLog(content: string): Set<string> {
  const accessed = new Set<string>();
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('{')) {
      try {
        const obj = JSON.parse(line) as Record<string, unknown>;
        const candidate =
          obj.host ?? obj.query_host ?? obj.domain ?? obj.hostname ?? obj.url;
        if (typeof candidate === 'string' && candidate.trim()) {
          const normalized = normalizeHost(candidate);
          if (normalized) accessed.add(normalized);
          continue;
        }
      } catch {
        // Fall through to plain-text token extraction
      }
    }

    const urlMatch = line.match(/https?:\/\/([a-z0-9.-]+)/i);
    if (urlMatch?.[1]) {
      accessed.add(urlMatch[1].toLowerCase().replace(/\.$/, ''));
      continue;
    }

    const domainMatches = line.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi);
    if (domainMatches) {
      for (const dom of domainMatches) {
        accessed.add(dom.toLowerCase().replace(/\.$/, ''));
      }
    }
  }

  return accessed;
}

function normalizeHost(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).hostname.toLowerCase().replace(/\.$/, '') || null;
  } catch {
    return trimmed.toLowerCase().replace(/\.$/, '') || null;
  }
}

async function fetchLocalNet(): Promise<{ proxy: string; dnsLabel: string }> {
  try {
    const resp = await fetch('/api/local-net');
    if (resp.ok) {
      const data = (await resp.json()) as { proxy?: string; dns?: string };
      return {
        proxy: data.proxy || 'direct (no env proxy)',
        dnsLabel: data.dns || 'unknown',
      };
    }
  } catch {
    // Fallback when running outside Vite dev server
  }
  return {
    proxy: 'unavailable (requires Vite dev server)',
    dnsLabel: 'unavailable (requires Vite dev server)',
  };
}

async function resolveRealHostIp(host: string | null): Promise<string> {
  if (!host) return 'none';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    return `${host} (literal in payload)`;
  }

  try {
    const resp = await fetch(`/api/resolve-host?host=${encodeURIComponent(host)}`);
    if (!resp.ok) return `lookup error (HTTP ${resp.status})`;
    const data = (await resp.json()) as { addresses?: string[]; error?: string };
    if (data.addresses && data.addresses.length > 0) {
      return data.addresses.join(', ');
    }
    return data.error ? `unresolved (${data.error})` : 'no A/AAAA records';
  } catch {
    return 'unavailable (requires Vite dev server)';
  }
}

function formatAccessed(host: string | null, accessedHosts: Set<string>): string {
  if (!host) return 'False';
  return accessedHosts.has(host.toLowerCase().replace(/\.$/, '')) ? 'True' : 'False';
}

export async function runCharizhiByEventId(
  eventId: string,
  events: ShellEvent[],
  accessedHosts: Set<string> = new Set()
): Promise<string[]> {
  const target = events.find(
    (ev) => ev.event_id === eventId || ev.event_id.startsWith(eventId)
  );
  if (!target) {
    return [`charizhi: event_id not found: ${eventId}`];
  }

  const { proxy, dnsLabel } = await fetchLocalNet();
  const host = target.parsed.host;
  const remoteIp = await resolveRealHostIp(host);
  const accessed = formatAccessed(host, accessedHosts);

  return [
    `event_id=${target.event_id}`,
    `defender_proxy=${proxy} | defender_dns=${dnsLabel}`,
    `target_host=${host ?? 'null'} | target_ip=${remoteIp} | accessed=${accessed}`,
  ];
}

export async function runCharizhiAllHosts(
  hosts: string[],
  accessedHosts: Set<string> = new Set()
): Promise<string[]> {
  const { proxy, dnsLabel } = await fetchLocalNet();
  const uniqueHosts = Array.from(new Set(hosts.map((h) => h.toLowerCase())));
  if (uniqueHosts.length === 0) {
    return [`proxy=${proxy} | dns=${dnsLabel}`, 'host=(none) | ip=none | accessed=False'];
  }

  const lines: string[] = [];
  for (const host of uniqueHosts) {
    const remoteIp = await resolveRealHostIp(host);
    const accessed = formatAccessed(host, accessedHosts);
    lines.push(
      `host=${host} | ip=${remoteIp} | accessed=${accessed} | proxy=${proxy} | dns=${dnsLabel}`
    );
  }
  return lines;
}
