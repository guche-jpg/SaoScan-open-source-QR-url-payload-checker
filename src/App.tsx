import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { scanVideoFrame, startLocalCamera, stopLocalCamera, } from './qrDecoder';
import CameraModal from './CameraModal';
import ShellBar from './ShellBar';
import { downloadLogS } from './exportLog';

type Page = 'scan' | 'generate' | 'stats' | 'pending' | 'history' | 'logs' | 'rules' | 'settings';

interface ScanEvent {
  event_id: string;
  observed_at: string;
  mode: 'supervised';
  raw_payload: string;
  parsed: { scheme: string; host: string | null; is_punycode: boolean };
  risk_flags: string[];
  admin_decision: 'pending_review' | 'approved' | 'rejected';
}
interface ScanSettings {
  autoBake: boolean;
  sqlCipherMode: boolean;
  blockNonHttp: boolean;
  flagPunycode: boolean;
  flagPlainHttp: boolean;
  showHex: boolean;
}

const NAV_GROUPS: { heading: string; items: { id: Page; label: string; address: string }[] }[] = [
  {
    heading: '常规',
    items: [
      { id: 'scan', label: '扫描', address: 'saoscan://scan' },
      { id: 'generate', label: '制码', address: 'saoscan://generate' },
      { id: 'stats', label: '风险统计', address: 'saoscan://stats' },
    ],
  },
  {
    heading: '审核',
    items: [
      { id: 'pending', label: '待审核', address: 'saoscan://pending' },
      { id: 'history', label: '记录', address: 'saoscan://history' },
      { id: 'logs', label: '日志流', address: 'saoscan://logs' },
    ],
  },
  {
    heading: '本地',
    items: [
      { id: 'rules', label: '规则', address: 'saoscan://rules' },
      { id: 'settings', label: '设置', address: 'saoscan://settings' },
    ],
  },
];

const ALL_ITEMS = NAV_GROUPS.flatMap((group) => group.items);
const SAMPLES = [
  'https://example.org',
  'https://xn--pple-43d.com',
  'javascript:alert(document.domain)',
];

const cardStyle: CSSProperties = {
  background: '#121216',
  border: '1px solid #22222a',
  borderRadius: 12,
  padding: 14,
};

const btnStyle: CSSProperties = {
  background: '#141414',
  color: '#d4d4d4',
  border: '1px solid #2e2e2e',
  borderRadius: 4,
  padding: '3px 9px',
  fontSize: 11,
  cursor: 'pointer',
};

function buildEvent(
  raw: string,
  opts: { blockNonHttp: boolean; flagPunycode: boolean; flagPlainHttp: boolean }
): ScanEvent {
  const flags: string[] = [];
  let scheme = 'plain_text';
  let host: string | null = null;
  if (/[\x00-\x1f\x7f]/.test(raw)) {
    flags.push('control_char_injection');
  }
  try {
    const url = new URL(raw);
    scheme = url.protocol.replace(':', '').toLowerCase();
    host = url.hostname || null;
    if (opts.blockNonHttp && scheme !== 'https' && scheme !== 'http') {
      flags.push('non_http_scheme');
    }
    if (opts.flagPlainHttp && scheme === 'http') {
      flags.push('plaintext_http');
    }
        if (opts.flagPunycode && host && host.includes('xn--')) {
      flags.push('punycode_host');
    }
  } catch {
    const cleaned = raw.trim();
    if (/^1[0-5]\d{16}$/.test(cleaned)) {
      scheme = 'payment_token';
      flags.push('wechat_pay_code');
    } else {
      flags.push('unparsed_text');
    }
  }
  return {
    event_id: crypto.randomUUID(),
    observed_at: new Date().toISOString(),
    mode: 'supervised',
    raw_payload: raw,
    parsed: { scheme, host, is_punycode: Boolean(host && host.includes('xn--')) },
    risk_flags: flags,
    admin_decision: 'pending_review',
  };
}
function formatQrData(ev: ScanEvent, isEncrypted = false) {
  const bytes = new TextEncoder().encode(ev.raw_payload);
  const frame: Record<string, unknown> = {
    format: 'qr.data/v1',
    mode: 'byte_stub',
    byte_length: bytes.length,
    version: null,
    ec_level: null,
    mask: null,
  };

  if (!isEncrypted) {
    const hex = Array.from(bytes.slice(0, 24))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ');
    frame.hex_preview = bytes.length > 24 ? `${hex} ...` : hex;
  }

  return JSON.stringify(frame, null, 2);
}


function detectPiExposure(raw: string): string[] {
  const cleaned = raw.trim();
  const hits: string[] = [];
  if (/\b\d{17}[\dXx]\b/.test(cleaned)) hits.push('cn_id_pattern');
  if (/(?<!\d)1[3-9]\d{9}(?!\d)/.test(cleaned)) hits.push('cn_mobile_pattern');
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(cleaned)) hits.push('email_pattern');
  if (/^https?:\/\/(wa\.me|api\.whatsapp\.com|u\.wechat\.com|weixin\.qq\.com)\//i.test(cleaned)) {
    hits.push('messaging_contact_link');
  }
  if (/^1[0-5]\d{16}$/.test(cleaned)) {
    hits.push('payment_auth_token');
  }
  return hits;
}

function formatJsonbPreview(ev: ScanEvent, isEncrypted: boolean) {
  if (!isEncrypted) {
    return JSON.stringify(ev, null, 2);
  }

  return JSON.stringify(
    {
      event_id: '<redacted>',
      observed_at: ev.observed_at,
      mode: ev.mode,
      storage_state: 'encrypted',
      raw_payload: '<encrypted blob omitted in preview>',
      parsed: {
        scheme: ev.parsed.scheme,
        host: ev.parsed.host ? '<redacted>' : null,
        is_punycode: ev.parsed.is_punycode,
      },
      risk_flags: ev.risk_flags,
      admin_decision: ev.admin_decision,
    },
    null,
    2
  );
}
function formatSqlitePreview(ev: ScanEvent, isEncrypted = false) {
  const storageState = isEncrypted ? 'encrypted' : 'decrypted';
  const piHits = isEncrypted ? [] : detectPiExposure(ev.raw_payload);
  const exposureFlag =
    !isEncrypted && piHits.length > 0 ? 'sensitive_pi_exposed' : 'none';

  return [
    'INSERT INTO scan_events (event_id, observed_at, storage_state, exposure_flag, payload, decision)',
    'VALUES (?, ?, ?, ?, jsonb(?), ?);',
    '',
    `-- bind[0]: ${isEncrypted ? '<event_id redacted>' : ev.event_id}`,
    `-- bind[1]: ${ev.observed_at}`,
    `-- bind[2]: ${storageState}`,
    `-- bind[3]: ${exposureFlag}${piHits.length > 0 ? ` (${piHits.join(', ')})` : ''}`,
    `-- bind[4]: ${isEncrypted ? '<ciphertext omitted in preview>' : JSON.stringify(ev)}`,
    `-- bind[5]: ${ev.admin_decision}`,
  ].join('\n');
}

function IOSSwitch({
  checked,
  onCheckedChange,
  ariaLabel,
  disabled = false,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <div
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={() => {
        if (!disabled) onCheckedChange(!checked);
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          onCheckedChange(!checked);
        }
      }}
      style={{
        width: 36,
        height: 20,
        borderRadius: 999,
        padding: 2,
        background: checked ? '#7c3aed' : '#1f1f26',
        border: '1px solid #2e2e38',
        display: 'flex',
        alignItems: 'center',
        justifyContent: checked ? 'flex-end' : 'flex-start',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        flexShrink: 0,
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: 14,
          height: 14,
          borderRadius: '50%',
          background: '#f5f5f5',
        }}
      />
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>('scan');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sampleIndex, setSampleIndex] = useState(0);
    const [events, setEvents] = useState<ScanEvent[]>(() => {
    try {
      const saved = sessionStorage.getItem('saoscan_events_v1');
      return saved ? (JSON.parse(saved) as ScanEvent[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('saoscan_events_v1', JSON.stringify(events));
    } catch {
      // Ignore quota errors in restricted browser contexts
    }
  }, [events]);
  const [settings, setSettings] = useState<ScanSettings>({
    autoBake: true,
    sqlCipherMode: false,
    blockNonHttp: true,
    flagPunycode: true,
    flagPlainHttp: true,
    showHex: true,
  });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camOn, setCamOn] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [adminUnlocked, setAdminUnlocked] = useState(false);

      async function toggleCamera() {
    setCamError(null);
    if (camOn) {
      stopLocalCamera(streamRef.current);
      streamRef.current = null;
      setCamOn(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('当前地址不支持摄像头（请使用 http://localhost:5173）');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
      streamRef.current = stream;
      setCamOn(true);
    } catch (err) {
      setCamError(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    }
  }

  useEffect(() => {
    if (!camOn || !videoRef.current || !streamRef.current) return;
    const video = videoRef.current;
    if (video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
    }
    video.play().catch((err) => {
      setCamError(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    });
  }, [camOn]);


    const visibleEvents = settings.autoBake
    ? events.map((ev) => ({
        ...ev,
        risk_flags: ev.risk_flags.filter((flag) => {
          if (flag === 'non_http_scheme') return settings.blockNonHttp;
          if (flag === 'plaintext_http') return settings.flagPlainHttp;
          if (flag === 'punycode_host') return settings.flagPunycode;
          return true;
        }),
      }))
    : ([] as typeof events);


  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  function captureFrame() {
    if (!videoRef.current) return;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const frame = scanVideoFrame(videoRef.current, canvasRef.current);
    if (frame) {
      setEvents((prev) => [...prev, buildEvent(frame.text, settings)]);
    }
  }
  function toggleSetting(key: keyof ScanSettings, next: boolean) {
    setSettings((prev) => ({ ...prev, [key]: next }));
  }
  const current = ALL_ITEMS.find((item) => item.id === page) ?? ALL_ITEMS[0];
  const statCards = [
    { label: '今天扫描', value: events.length },
    { label: '待审核', value: events.filter((e) => e.admin_decision === 'pending_review').length },
    { label: '风险命中', value: events.filter((e) => e.risk_flags.length > 0).length },
    { label: '已拦截', value: events.filter((e) => e.admin_decision === 'rejected').length },
  ];

    const highCount = events.filter((e) => e.risk_flags.includes('non_http_scheme')).length;
  const medCount = events.filter(
    (e) =>
      !e.risk_flags.includes('non_http_scheme') &&
      (e.risk_flags.includes('punycode_host') || e.risk_flags.includes('plaintext_http'))
  ).length;
  const lowCount = Math.max(0, events.length - highCount - medCount);
  const totalForPie = Math.max(1, events.length);
  const highEnd = (highCount / totalForPie) * 100;
  const medEnd = highEnd + (medCount / totalForPie) * 100;

      function handleScan() {
    if (!adminUnlocked) {
      setCamError('请先在终端输入口令解锁（点「看」可显示输入）');
      return;
    }
    const raw = SAMPLES[sampleIndex % SAMPLES.length];
    setEvents((prev) => [...prev, buildEvent(raw, settings) as ScanEvent]);
    setSampleIndex((i) => i + 1);
  }


  function handleDecision(id: string, decision: 'approved' | 'rejected') {
    setEvents((prev) =>
      prev.map((ev) => (ev.event_id === id ? { ...ev, admin_decision: decision } : ev))
    );
  }

    function pickTool(target: 'scan' | 'generate') {
    setPage(target);
    setMenuOpen(false);
  }

  const settingRows: { key: keyof ScanSettings; title: string; desc: string }[] = [
    { key: 'autoBake', title: '自动解析 (Auto Bake)', desc: '捕获载荷后立即生成 jsonb / sql / qr.data' },
    {
      key: 'sqlCipherMode',
      title: 'SQLCipher 加密预览模式',
      desc: '关闭时以解密态显示紫色 sudo-admin@saoscan -# 终端提示符',
    },
    { key: 'blockNonHttp', title: '标记非 HTTP 协议', desc: '拦截 javascript: / data: / file: 等危险协议' },
    { key: 'flagPunycode', title: '检测 Punycode 域名', desc: '标记含 xn-- 的仿冒国际化域名' },
    { key: 'flagPlainHttp', title: '标记明文 HTTP', desc: '将未加密 http:// 归类为中危' },
    { key: 'showHex', title: '输出 UTF-8 十六进制预览', desc: '在 3 · qr.data 中保留 hex_preview 字段' },
  ];

  return (
    <div style={{ height: '100vh', background: '#000', color: '#f5f5f5', display: 'flex', flexDirection: 'column', overflow: 'hidden', fontFamily: 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif' }}>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <aside style={{ width: 205, background: '#050505', borderRight: '1px solid #1f1f1f', padding: 14, display: 'flex', flexDirection: 'column', gap: 16, overflowY: 'auto' }}>
          <div>
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, background: menuOpen ? '#121216' : 'transparent', border: menuOpen ? '1px solid #1f1f1f' : '1px solid transparent', outline: 'none', borderRadius: 8, padding: 6, color: '#f5f5f5', cursor: 'pointer', textAlign: 'left' }}
            >
              <img src={page === 'generate' ? '/制码.JPG' : '/saoscan.JPG'} alt="SaoScan" style={{ width: 32, height: 32, objectFit: 'contain', mixBlendMode: 'screen' }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>SaoScan</div>
                <div style={{ fontSize: 11, color: '#737373' }}>点击切换模式</div>
              </div>
              {menuOpen && <span style={{ fontSize: 11, color: '#737373' }}>▴</span>}
            </button>

                        {menuOpen && (
              <div style={{ marginTop: 6, background: '#0a0a0c', border: '1px solid #2e2e2e', borderRadius: 8, padding: 6, display: 'grid', gap: 4 }}>
                <button type="button" onClick={() => pickTool('scan')} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', borderRadius: 6, border: page === 'scan' ? '1px solid #333' : '1px solid transparent', background: page === 'scan' ? '#141414' : 'transparent', color: '#f5f5f5', cursor: 'pointer', fontSize: 12, textAlign: 'left' }}>
                  <img src="/saoscan.JPG" alt="扫" style={{ width: 26, height: 26, objectFit: 'contain', mixBlendMode: 'screen' }} />
                  <span>扫 · 扫码审核</span>
                </button>
                <button type="button" onClick={() => pickTool('generate')} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', borderRadius: 6, border: page === 'generate' ? '1px solid #333' : '1px solid transparent', background: page === 'generate' ? '#141414' : 'transparent', color: '#f5f5f5', cursor: 'pointer', fontSize: 12, textAlign: 'left' }}>
                  <img src="/制码.JPG" alt="制码" style={{ width: 38, height: 22, objectFit: 'contain', mixBlendMode: 'screen' }} />
                  <span>制码 · 生成二维码</span>
                </button>
              </div>
            )}
          </div>

                    <nav style={{ display: 'grid', gap: 14 }}>
            {NAV_GROUPS.map((group) => (
              <div key={group.heading} style={{ display: 'grid', gap: 4 }}>
                <div style={{ fontSize: 11, color: '#666', padding: '0 8px' }}>{group.heading}</div>
                {group.items
                  .filter((item) => item.id !== 'settings')
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPage(item.id)}
                      style={{
                        textAlign: 'left',
                        padding: '7px 10px',
                        borderRadius: 6,
                        border: page === item.id ? '1px solid #2e2e2e' : '1px solid transparent',
                        background: page === item.id ? '#141414' : 'transparent',
                        color: page === item.id ? '#fff' : '#9a9a9a',
                        cursor: 'pointer',
                        fontSize: 13,
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
              </div>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setPage('settings')}
            title="设置"
            aria-label="设置"
            style={{
              marginTop: 'auto',
              padding: 4,
              width: '100%',
              background: 'transparent',
              border: page === 'settings' ? '1px solid #2e2e2e' : '1px solid transparent',
              borderRadius: 8,
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
              opacity: page === 'settings' ? 1 : 0.85,
            }}
          >
            <img
              src="/settingsbutton.jpeg"
              alt="设置"
              style={{
                width: '100%',
                height: 'auto',
                objectFit: 'contain',
                mixBlendMode: 'screen',
                display: 'block',
              }}
            />
          </button>
        </aside>
        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ flex: 1, padding: 20, overflowY: 'auto', display: 'grid', gap: 16, alignContent: 'start' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 16 }}>{current.label}</strong>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={handleScan}
                  style={{
                    background: '#7c3aed',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 6,
                    padding: '4px 9px',
                    fontSize: 11,
                    width: 'fit-content',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                  }}
                >
                  + 模拟人工扫描
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!adminUnlocked) {
                      setCamError('请先在终端输入口令解锁（点「看」可显示输入）');
                      return;
                    }
                    setCamOn(true);
                  }}
                  style={{
                    ...btnStyle,
                    width: 'fit-content',
                    padding: '4px 7px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {camOn ? '停止摄像头' : '开启摄像头'}
                </button>
                <button
                  type="button"
                  onClick={captureFrame}
                  style={{
                    ...btnStyle,
                    width: 'fit-content',
                    padding: '4px 7px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  抓取一帧解码
                </button>
              </div>
            </div>

                        {page === 'scan' ? (
              <div style={{ display: 'grid', gap: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                  {statCards.map((card) => (
                    <div key={card.label} style={cardStyle}>
                      <div style={{ fontSize: 22, fontWeight: 700 }}>{card.value}</div>
                      <div style={{ fontSize: 12, color: '#a1a1aa', marginTop: 4 }}>{card.label}</div>
                    </div>
                  ))}
                </div>

                <div
  style={{
    display: 'grid',
    placeItems: 'center',
    width: '100%',
  }}
>
  <img
    src="/长城.JPG"
    alt=""
    aria-hidden="true"
    style={{
      gridArea: '1 / 1',
      width: '100%',
      height: 'auto',
      maxHeight: 420,
      objectFit: 'contain',
      opacity: 0.35,
      mixBlendMode: 'screen',
      pointerEvents: 'none',
    }}
  />
  <img
    src="/上有.JPG"
    alt="上有天堂，下有 SaoScan"
    style={{
      gridArea: '1 / 1',
      position: 'relative',
      height: 300,
      width: 'auto',
      maxWidth: '100%',
      objectFit: 'contain',
      mixBlendMode: 'screen',
    }}
  />
</div>

              </div>
                        ) : page === 'generate' ? (
              <div style={{ display: 'grid', gap: 16 }}>
                <div style={{ background: '#121216', border: '1px dashed #2e2e38', borderRadius: 12, padding: 24, display: 'flex', alignItems: 'center', gap: 16 }}>
                  <img src="/制码.JPG" alt="制码" style={{ width: 96, height: 54, objectFit: 'contain', mixBlendMode: 'screen' }} />
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>制码模块（待接入自研引擎）</div>
                    <div style={{ fontSize: 12, color: '#8a8a8a', marginTop: 4 }}>后续在此接入 Reed-Solomon 纠错与掩模编码逻辑。</div>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    placeItems: 'center',
                    width: '100%',
                  }}
                >
                  <img
                    src="/长城.JPG"
                    alt=""
                    aria-hidden="true"
                    style={{
                      gridArea: '1 / 1',
                      width: '100%',
                      height: 'auto',
                      maxHeight: 420,
                      objectFit: 'contain',
                      opacity: 0.35,
                      mixBlendMode: 'screen',
                      pointerEvents: 'none',
                    }}
                  />
                  <img
                    src="/上有.JPG"
                    alt="上有天堂，下有 SaoScan"
                    style={{
                      gridArea: '1 / 1',
                      position: 'relative',
                      height: 300,
                      width: 'auto',
                      maxWidth: '100%',
                      objectFit: 'contain',
                      mixBlendMode: 'screen',
                    }}
                  />
                </div>
              </div>
            ) : page === 'stats' ? (
              <div style={{ display: 'grid', gap: 14 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                  {statCards.map((card) => (
                    <div key={card.label} style={cardStyle}>
                      <div style={{ fontSize: 22, fontWeight: 700 }}>{card.value}</div>
                      <div style={{ fontSize: 12, color: '#a1a1aa', marginTop: 4 }}>{card.label}</div>
                    </div>
                  ))}
                </div>

                <div style={{ ...cardStyle, display: 'grid', gridTemplateColumns: '140px minmax(0, 1fr)', gap: 16, alignItems: 'center' }}>
                  <div
                    style={{
                      width: 120,
                      height: 120,
                      borderRadius: '50%',
                      background:
                        events.length === 0
                          ? '#1e1e26'
                          : `conic-gradient(#f87171 0% ${highEnd}%, #fbbf24 ${highEnd}% ${medEnd}%, #4ade80 ${medEnd}% 100%)`,
                    }}
                  />
                  <div style={{ display: 'grid', gap: 8, fontSize: 12 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>严重程度分布</div>
                    {[
                      { label: '高危 (non_http)', count: highCount, color: '#f87171' },
                      { label: '中危 (punycode / http)', count: medCount, color: '#fbbf24' },
                      { label: '安全 (clean)', count: lowCount, color: '#4ade80' },
                    ].map((row) => (
                      <div key={row.label} style={{ display: 'grid', gap: 4 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>{row.label}</span>
                          <span>{row.count}</span>
                        </div>
                        <div style={{ height: 6, background: '#1e1e26', borderRadius: 999, overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${(row.count / totalForPie) * 100}%`,
                              background: row.color,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 260px', gap: 12, alignItems: 'start' }}>
                  <div style={cardStyle}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>风险明细</div>
                    {events.length === 0 ? (
                      <div style={{ fontSize: 12, color: '#71717a' }}>暂无记录，先点击右上角「+ 模拟人工扫描」。</div>
                    ) : (
                      <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 90px 140px', gap: 8, color: '#71717a', padding: '6px 4px', borderBottom: '1px solid #22222a' }}>
                          <div>载荷</div>
                          <div>协议</div>
                          <div>风险标签</div>
                        </div>
                        {events.map((ev) => (
                          <div key={ev.event_id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 90px 140px', gap: 8, padding: '8px 4px', borderBottom: '1px solid #18181d' }}>
                            <div style={{ fontFamily: 'ui-monospace, monospace', overflowWrap: 'anywhere' }}>{ev.raw_payload}</div>
                            <div style={{ color: '#a1a1aa' }}>{ev.parsed.scheme}</div>
                            <div style={{ color: ev.risk_flags.length > 0 ? '#f87171' : '#4ade80' }}>
                              {ev.risk_flags.length > 0 ? ev.risk_flags.join(', ') : 'clean'}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ ...cardStyle, display: 'grid', gap: 6, fontSize: 12, color: '#a1a1aa' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#f5f5f5', marginBottom: 4 }}>规则命中统计</div>
                    <div>punycode_host：{events.filter((e) => e.risk_flags.includes('punycode_host')).length}</div>
                    <div>non_http_scheme：{events.filter((e) => e.risk_flags.includes('non_http_scheme')).length}</div>
                    <div>plaintext_http：{events.filter((e) => e.risk_flags.includes('plaintext_http')).length}</div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!adminUnlocked}
                  onClick={() => downloadLogS(visibleEvents, adminUnlocked)}
                  title="盖章验码 · 导出并打印 Log.s"
                  aria-label="印码 · 导出并打印 Log.s"
                  style={{
                    width: '100%',
                    padding: '14px 24px',
                    borderRadius: 12,
                    border: '2px solid #ef4444',
                    background: '#c92a2a',
                    color: '#fef2f2',
                    fontSize: 18,
                    fontWeight: 700,
                    letterSpacing: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 14,
                    boxShadow: adminUnlocked
                      ? '0 0 24px rgba(239, 68, 68, 0.35)'
                      : 'none',
                    opacity: adminUnlocked ? 1 : 0.45,
                    cursor: adminUnlocked ? 'pointer' : 'not-allowed',
                  }}
                >
                  <img
                    src="/印码.jpeg"
                    alt="印码"
                    style={{
                      width: 256,
                      height: 256,
                      objectFit: 'contain',
                      borderRadius: 6,
                      flexShrink: 0,
                    }}
                  />
                  <span>导出 Log.s ({visibleEvents.length})</span>
                </button>
              </div>
            ) : page === 'logs' ? (
                <button
                  type="button"
                  disabled={!adminUnlocked}
                  onClick={() => downloadLogS(visibleEvents, adminUnlocked)}
                  title="盖章验码 · 导出并打印 Log.s"
                  aria-label="印码 · 导出并打印 Log.s"
                  style={{
  width: 'fit-content',
  maxWidth: 'max-content',
  justifySelf: 'start',
  padding: '12px 20px',
  borderRadius: 12,
  border: '2px solid #ef4444',
  background: '#c92a2a',
  color: '#fef2f2',
  fontSize: 18,
  fontWeight: 700,
  letterSpacing: 1.5,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  whiteSpace: 'nowrap',
  boxShadow: adminUnlocked
    ? '0 0 24px rgba(239, 68, 68, 0.35)'
    : 'none',
  opacity: adminUnlocked ? 1 : 0.45,
  cursor: adminUnlocked ? 'pointer' : 'not-allowed',
}}

                >
                  <img
                    src="/印码.jpeg"
                    alt="印码"
                    style={{
                      width: 256,
                      height: 256,
                      objectFit: 'contain',
                      borderRadius: 6,
                      flexShrink: 0,
                    }}
                  />
                                   <span>导出 Log.s ({visibleEvents.length})</span>
                </button>
                                    ) : page === 'settings' ? (
              <div style={{ ...cardStyle, display: 'grid', gap: 12, maxWidth: 560 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>本地分析选项</div>
                {settingRows.map((row) => (
                  <div
                    key={row.key}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 16,
                      paddingBottom: 10,
                      borderBottom: '1px solid #1c1c24',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, color: '#f4f4f5' }}>{row.title}</div>
                      <div style={{ fontSize: 11, color: '#71717a', marginTop: 2 }}>{row.desc}</div>
                    </div>
                    <IOSSwitch
                      checked={Boolean(settings[row.key])}
                      ariaLabel={row.title}
                      disabled={row.key !== 'sqlCipherMode' && !adminUnlocked}
                      onCheckedChange={(next) => toggleSetting(row.key, next)}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                {statCards.map((card) => (
                  <div key={card.label} style={cardStyle}>
                    <div style={{ fontSize: 22, fontWeight: 700 }}>{card.value}</div>
                    <div style={{ fontSize: 12, color: '#a1a1aa', marginTop: 4 }}>{card.label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

                         {page !== 'settings' && (
         <section
           style={{
             height: 'calc(230px + 31mm)',
             background: '#050505',
             borderTop: '1px solid #1f1f1f',
             display: 'flex',
             flexDirection: 'column',
             fontFamily: 'ui-monospace, monospace',
           }}
         >
                        <div
              style={{
                padding: '6px 12px',
                fontSize: 11,
                color: '#8a8a8a',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{adminUnlocked ? 'admin' : 'user'}@saoscan — jsonb | sql | qr.data ({events.length})</span>
              <button type="button" onClick={() => setEvents([])} style={btnStyle}>
                清空
              </button>
            </div>
            <ShellBar
  sqlCipherMode={settings.sqlCipherMode}
  events={visibleEvents}
  hosts={visibleEvents
    .map((ev) => ev.parsed.host)
    .filter((host): host is string => Boolean(host))}
              buttonStyle={btnStyle}
              isAdmin={adminUnlocked}
              onAdminUnlock={setAdminUnlocked}
            />
            <div style={{ flex: 1, overflowY: 'auto', minHeight: 0, fontSize: 11 }}>
              <div
                style={{
                  position: 'sticky',
                  top: 0,
                  background: '#050505',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  color: '#a1a1aa',
                }}
              >
                <div style={{ padding: '6px 10px', borderRight: '1px solid #1a1a1a' }}>1 · jsonb</div>
                <div style={{ padding: '6px 10px', borderRight: '1px solid #1a1a1a' }}>2 · sql</div>
                <div style={{ padding: '6px 10px' }}>3 · qr.data</div>
              </div>

              {events.length === 0 ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    color: '#525252',
                  }}
                >
                  <div style={{ padding: 10, borderRight: '1px solid #1a1a1a' }}>等待人工扫描事件...</div>
                  <div style={{ padding: 10, borderRight: '1px solid #1a1a1a' }}>等待参数化 SQL...</div>
                  <div style={{ padding: 10 }}>等待 qr.data 帧...</div>
                </div>
              ) : (
                events.map((ev) => (
                  <div
                    key={ev.event_id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      borderBottom: '1px solid #161616',
                    }}
                  >
                    <div style={{ padding: 10, borderRight: '1px solid #1a1a1a' }}>
                      <pre style={{ margin: 0, color: '#d4d4d4', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {formatJsonbPreview(ev, settings.sqlCipherMode)}
                      </pre>
                      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                        <button type="button" onClick={() => handleDecision(ev.event_id, 'approved')} style={btnStyle}>
                          通过
                        </button>
                        <button type="button" onClick={() => handleDecision(ev.event_id, 'rejected')} style={btnStyle}>
                          拒绝
                        </button>
                      </div>
                    </div>

                    <div style={{ padding: 10, borderRight: '1px solid #1a1a1a' }}>
                      <pre style={{ margin: 0, color: '#93c5fd', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {formatSqlitePreview(ev, settings.sqlCipherMode)}
                      </pre>
                    </div>

                    <div style={{ padding: 10 }}>
                      <pre style={{ margin: 0, color: '#86efac', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {formatQrData(ev, settings.sqlCipherMode)}
                      </pre>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}
        </main>
      </div>

      {camOn && (
        <CameraModal
          buttonStyle={btnStyle}
          onClose={() => setCamOn(false)}
          onDecoded={(text) => setEvents((prev) => [...prev, buildEvent(text, settings)])}
        />
      )}
    </div>
  );
}