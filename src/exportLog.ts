export interface ExportableEvent {
  event_id: string;
  observed_at: string;
  raw_payload: string;
  parsed: { scheme: string; host: string | null; is_punycode: boolean };
  risk_flags: string[];
  admin_decision: 'pending_review' | 'approved' | 'rejected';
}

function stampLabel(decision: ExportableEvent['admin_decision']): string {
  if (decision === 'approved') return '安 (approved)';
  if (decision === 'rejected') return '危 (rejected)';
  return '待 (pending_review)';
}

export function formatLogS(events: ExportableEvent[], isAdmin: boolean): string {
  const header = [
    '# SaoScan Offline Audit Log (Log.s)',
    `# Generated: ${new Date().toISOString()}`,
    `# Mode: ${isAdmin ? 'admin@saoscan -#' : 'user@saoscan -$'} (local demo gate)`,
    `# Total events: ${events.length}`,
    '',
  ];

  if (events.length === 0) {
    return [...header, '# (no events recorded)'].join('\n') + '\n';
  }

  const blocks = events.map((ev, idx) => {
    const seq = String(idx + 1).padStart(3, '0');
    const byteLen = new TextEncoder().encode(ev.raw_payload).length;
    const safePayload = ev.raw_payload.replace(/[\r\n]+/g, ' ');
    return [
      `[${seq}] STAMP=${stampLabel(ev.admin_decision)} | AT=${ev.observed_at}`,
      `      ID      : ${ev.event_id}`,
      `      PAYLOAD : ${safePayload}`,
      `      PARSED  : scheme=${ev.parsed.scheme} host=${ev.parsed.host ?? 'null'} punycode=${ev.parsed.is_punycode}`,
      `      FLAGS   : ${ev.risk_flags.length > 0 ? ev.risk_flags.join(', ') : 'clean'}`,
      `      QR_DATA : qr.data/v1 mode=byte_stub bytes=${byteLen}`,
      '',
    ].join('\n');
  });

  return [...header, ...blocks].join('\n');
}

export function downloadLogS(events: ExportableEvent[], isAdmin: boolean): void {
  const text = formatLogS(events, isAdmin);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Log.txt';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}