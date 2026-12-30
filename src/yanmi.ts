export interface YanmiResult {
  ok: boolean;
  lines: string[];
}

const ALLOWED_COMMANDS = new Set(['yanmi']);

function buildBanner(label: string): string[] {
  const inner = ` YANMI · ${label} `;
  const bar = '═'.repeat(inner.length);
  return [`╔${bar}╗`, `║${inner}║`, `╚${bar}╝`];
}

export function runYanmiCommand(rawLine: string, isAdmin: boolean): YanmiResult {
  const trimmed = rawLine.trim();
  if (!trimmed) {
    return { ok: false, lines: ['usage: sudo run yanmi <candidate>'] };
  }

  const parts = trimmed.split(/\s+/);
  if (parts[0] !== 'sudo' || parts[1] !== 'run' || !ALLOWED_COMMANDS.has(parts[2])) {
    return {
      ok: false,
      lines: [
        `command not allowed: ${parts.slice(0, 3).join(' ')}`,
        'allowed: sudo run yanmi <candidate>',
      ],
    };
  }

  if (!isAdmin) {
    return {
      ok: false,
      lines: ['permission denied: unlock admin@saoscan -# first'],
    };
  }

  const candidate = parts.slice(3).join(' ');
  if (!candidate) {
    return { ok: false, lines: ['usage: sudo run yanmi <candidate>'] };
  }

  let pool = 0;
  if (/[a-z]/.test(candidate)) pool += 26;
  if (/[A-Z]/.test(candidate)) pool += 26;
  if (/[0-9]/.test(candidate)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(candidate)) pool += 32;

  const bits = Math.round(candidate.length * Math.log2(Math.max(1, pool)));
  const flags: string[] = [];
  if (candidate.length < 12) flags.push('short_length');
  if (/(.)\1{2,}/.test(candidate)) flags.push('repeated_chars');
  if (/(19|20)\d{2}/.test(candidate)) flags.push('year_pattern');
  if (/1234|abcd|qwerty/i.test(candidate)) flags.push('sequence_walk');

  const grade =
    bits >= 80 && flags.length === 0
      ? 'STRONG [安]'
      : bits >= 55
        ? 'FAIR [待]'
        : 'WEAK [危]';

  return {
    ok: true,
    lines: [
      ...buildBanner(grade),
      `length  : ${candidate.length} chars | pool: ${pool} | est_entropy: ~${bits} bits`,
      `flags   : ${flags.length > 0 ? flags.join(', ') : 'none'}`,
      'storage : candidate not logged to events or Log.txt',
    ],
  };
}
