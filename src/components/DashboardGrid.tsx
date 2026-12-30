import { useState } from 'react';

export interface ScanEventRow {
  event_id: string;
  observed_at: string;
  raw_payload: string;
  parsed: {
    scheme: string;
    host: string | null;
    is_punycode: boolean;
  };
  risk_flags: string[];
  admin_decision: 'pending_review' | 'approved' | 'rejected';
}

const cardStyle: React.CSSProperties = {
  background: '#121216',
  border: '1px solid #22222a',
  borderRadius: 12,
  padding: 16,
};

function pillStyle(tone: 'ok' | 'warn' | 'danger'): React.CSSProperties {
  const map = {
    ok: { bg: '#0f2419', fg: '#4ade80', border: '#1c442d' },
    warn: { bg: '#261f0e', fg: '#fbbf24', border: '#4a3a16' },
    danger: { bg: '#2a1215', fg: '#f87171', border: '#522026' },
  }[tone];

  return {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    background: map.bg,
    color: map.fg,
    border: `1px solid ${map.border}`,
  };
}

export function DashboardGrid({
  events,
  onSimulate,
}: {
  events: ScanEventRow[];
  onSimulate: () => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending_review' | 'approved' | 'rejected'>('all');
  const [query, setQuery] = useState('');

  const pendingCount = events.filter((e) => e.admin_decision === 'pending_review').length;
  const flaggedCount = events.filter((e) => e.risk_flags.length > 0).length;
  const rejectedCount = events.filter((e) => e.admin_decision === 'rejected').length;

  const visible = events.filter((e) => {
    const matchesStatus = filter === 'all' || e.admin_decision === filter;
    const matchesQuery =
      !query.trim() || e.raw_payload.toLowerCase().includes(query.toLowerCase());
    return matchesStatus && matchesQuery;
  });

  const stats = [
    { label: '今日扫描', value: events.length, note: '本地会话实时统计' },
    { label: '待审核', value: pendingCount, note: '等待人工放行或拒绝' },
    { label: '风险命中', value: flaggedCount, note: '含 punycode 或非 HTTP 协议' },
    { label: '已拦截', value: rejectedCount, note: '未写入可信白名单' },
  ];

  return (
    <div
      style={{
        background: '#0a0a0c',
        color: '#f4f4f5',
        padding: 20,
        display: 'grid',
        gap: 16,
        overflowY: 'auto',
        flex: 1,
      }}
    >
      {/* Top header + search + primary action */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 600 }}>指挥中心</div>
          <div style={{ fontSize: 12, color: '#71717a' }}>
            本地人工监督 · {events.length} 条记录 · {flaggedCount} 条需关注
          </div>
        </div>

        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索载荷、域名、协议..."
          style={{
            flex: 1,
            maxWidth: 360,
            margin: '0 auto',
            height: 34,
            background: '#121216',
            border: '1px solid #22222a',
            borderRadius: 8,
            padding: '0 12px',
            color: '#e4e4e7',
            fontSize: 12,
            outline: 'none',
          }}
        />

        <button
          onClick={onSimulate}
          style={{
            background: '#7c3aed',
            color: '#ffffff',
            border: 'none',
            borderRadius: 8,
            padding: '8px 14px',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          + 模拟人工扫描
        </button>
      </div>

      {/* 4-column stat cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 12,
        }}
      >
        {stats.map((s) => (
          <div key={s.label} style={cardStyle}>
            <div style={{ fontSize: 24, fontWeight: 700, marginBottom: 4 }}>{s.value}</div>
            <div style={{ fontSize: 12, color: '#d4d4d8' }}>{s.label}</div>
            <div style={{ fontSize: 11, color: '#71717a', marginTop: 6 }}>{s.note}</div>
          </div>
        ))}
      </div>

      {/* Main 2-column split: table on left, stacked alerts on right */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 300px',
          gap: 12,
          alignItems: 'start',
        }}
      >
        <div style={cardStyle}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <strong style={{ fontSize: 14 }}>最近扫描事件</strong>
            <div style={{ display: 'flex', gap: 6 }}>
              {(
                [
                  ['all', '全部'],
                  ['pending_review', '待审核'],
                  ['approved', '通过'],
                  ['rejected', '拒绝'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  style={{
                    background: filter === key ? '#22222a' : 'transparent',
                    color: filter === key ? '#ffffff' : '#71717a',
                    border: '1px solid #22222a',
                    borderRadius: 6,
                    padding: '4px 8px',
                    fontSize: 11,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ color: '#71717a', textAlign: 'left', borderBottom: '1px solid #22222a' }}>
                <th style={{ padding: '8px 4px' }}>载荷</th>
                <th style={{ padding: '8px 4px' }}>协议</th>
                <th style={{ padding: '8px 4px' }}>状态</th>
                <th style={{ padding: '8px 4px' }}>风险标签</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ padding: 16, color: '#52525b' }}>
                    暂无匹配记录，点击右上角「+ 模拟人工扫描」。
                  </td>
                </tr>
              ) : (
                visible.map((ev) => (
                  <tr key={ev.event_id} style={{ borderBottom: '1px solid #18181d' }}>
                    <td style={{ padding: '10px 4px', fontFamily: 'ui-monospace, monospace' }}>
                      {ev.raw_payload}
                    </td>
                    <td style={{ padding: '10px 4px', color: '#a1a1aa' }}>{ev.parsed.scheme}</td>
                    <td style={{ padding: '10px 4px' }}>
                      <span
                        style={pillStyle(
                          ev.admin_decision === 'approved'
                            ? 'ok'
                            : ev.admin_decision === 'rejected'
                              ? 'danger'
                              : 'warn'
                        )}
                      >
                        {ev.admin_decision}
                      </span>
                    </td>
                    <td style={{ padding: '10px 4px' }}>
                      {ev.risk_flags.length === 0 ? (
                        <span style={pillStyle('ok')}>clean</span>
                      ) : (
                        ev.risk_flags.map((flag) => (
                          <span key={flag} style={{ ...pillStyle('danger'), marginRight: 4 }}>
                            {flag}
                          </span>
                        ))
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
              <strong style={{ fontSize: 14 }}>需要处理</strong>
              <span style={pillStyle(flaggedCount > 0 ? 'danger' : 'ok')}>
                {flaggedCount} 条告警
              </span>
            </div>
            <div style={{ fontSize: 12, color: '#a1a1aa', display: 'grid', gap: 8 }}>
              <div>待人工复核载荷：{pendingCount}</div>
              <div>可疑域名 / 协议：{flaggedCount}</div>
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
              <strong style={{ fontSize: 14 }}>规则引擎</strong>
              <span style={pillStyle('ok')}>本地在线</span>
            </div>
            <div style={{ fontSize: 12, color: '#a1a1aa', display: 'grid', gap: 6 }}>
              <div>• 拦截非 HTTP/HTTPS 协议</div>
              <div>• 标记 xn-- 国际化伪造域名</div>
              <div>• 输出参数化 jsonb 审计对象</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}