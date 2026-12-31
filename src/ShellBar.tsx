import { useState, type ChangeEvent, type CSSProperties, type FormEvent } from 'react';
import { runYanmiCommand } from './yanmi';
import {
  parseGatewayLog,
  runCharizhiAllHosts,
  runCharizhiByEventId,
  type ShellEvent,
} from './charizhi';

interface ShellBarProps {
  sqlCipherMode: boolean;
  events: ShellEvent[];
  hosts: string[];
  buttonStyle: CSSProperties;
  isAdmin: boolean;
  onAdminUnlock: (unlocked: boolean) => void;
}

const DEMO_ADMIN_PASS = 'BuDaoChangChengFeiHaoHan';

export default function ShellBar({
  sqlCipherMode,
  events,
  hosts,
  buttonStyle,
  isAdmin,
  onAdminUnlock,
}: ShellBarProps) {
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [note, setNote] = useState(
    isAdmin ? '本地演示模式已解锁（非服务端鉴权）' : '输入口令解锁本地 admin 视图'
  );
  const [cmd, setCmd] = useState('');
  const [cmdOut, setCmdOut] = useState<string[]>([]);
  const [activeTool, setActiveTool] = useState<'yanmi' | 'charizhi'>('yanmi');
  const [accessedHosts, setAccessedHosts] = useState<Set<string>>(() => new Set());
  const [gatewayLogLabel, setGatewayLogLabel] = useState('未加载网关日志');

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isAdmin) {
      setPassword('');
      setCmd('');
      setCmdOut([]);
      setActiveTool('yanmi');
      setAccessedHosts(new Set());
      setGatewayLogLabel('未加载网关日志');
      setNote('已切回 user@saoscan');
      onAdminUnlock?.(false);
      return;
    }
    if (password === DEMO_ADMIN_PASS) {
      setPassword('');
      setNote('本地演示模式已解锁（非服务端鉴权）');
      onAdminUnlock?.(true);
    } else {
      setNote('口令不匹配');
    }
  }

  async function handleGatewayLogUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const text = await file.text();
    const parsed = parseGatewayLog(text);
    setAccessedHosts(parsed);
    setGatewayLogLabel(`${file.name} (${parsed.size} hosts)`);
    setCmdOut([`loaded gateway log in memory: ${file.name} (${parsed.size} unique hosts)`]);
  }

  return (
    <>
      <form
        onSubmit={handleSubmit}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '6px 10px',
          background: '#050505',
          border: 'none',
          fontFamily: 'ui-monospace, monospace',
          fontSize: 11,
          color: '#d4d4d8',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ color: isAdmin ? '#fbbf24' : '#a1a1aa' }}>
            {isAdmin ? 'admin@saoscan -#' : 'user@saoscan -$'}
          </span>

          {!isAdmin && (
            <>
              <input
                id="saoscan-admin-pass"
                name="saoscan-admin-pass"
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="admin password"
                aria-label="admin password"
                style={{
                  background: 'transparent',
                  color: '#f4f4f5',
                  border: 'none',
                  borderRadius: 0,
                  padding: '3px 2px',
                  fontSize: 11,
                  fontFamily: 'ui-monospace, monospace',
                  width: 205,
                  outline: 'none',
                  boxShadow: 'none',
                  caretColor: '#f4f4f5',
                }}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                title={showPass ? '隐藏口令' : '看 · 显示口令 (kàn)'}
                aria-label={showPass ? '隐藏口令' : '看 · 显示口令'}
                style={{
                  ...buttonStyle,
                  width: 'fit-content',
                  padding: '3px 7px',
                  whiteSpace: 'nowrap',
                }}
              >
                {showPass ? '隐' : '看'}
              </button>
            </>
          )}

          <button
            type="submit"
            style={{
              ...buttonStyle,
              width: 'fit-content',
              padding: '3px 7px',
              whiteSpace: 'nowrap',
            }}
          >
            {isAdmin ? '退出 admin' : '进入'}
          </button>
        </div>

        <span style={{ color: '#71717a', whiteSpace: 'nowrap' }}>{note}</span>
      </form>

      {isAdmin && (
        <div
          style={{
            padding: '2px 10px 6px',
            background: '#050505',
            fontFamily: 'ui-monospace, monospace',
            fontSize: 11,
            color: '#d4d4d8',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span
              style={{
                fontFamily: 'ui-monospace, monospace',
                fontSize: 11,
                fontWeight: 600,
                color: !sqlCipherMode ? '#7c3aed' : '#71717a',
                whiteSpace: 'nowrap',
              }}
            >
              {!sqlCipherMode ? 'sudo-admin@saoscan -#' : 'saoscan (encrypted) >'}
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: '#71717a', whiteSpace: 'nowrap' }}>{gatewayLogLabel}</span>
              <label
                htmlFor="saoscan-gateway-log"
                style={{
                  ...buttonStyle,
                  width: 'fit-content',
                  padding: '2px 7px',
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                }}
              >
                导入 .jsonl/.log
              </label>
              <input
                id="saoscan-gateway-log"
                name="saoscan-gateway-log"
                type="file"
                accept=".jsonl,.log,.txt"
                onChange={handleGatewayLogUpload}
                style={{ display: 'none' }}
              />
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const cleanedCmd = cmd.trim().replace(/^打字\s*/, '');
              const idMatch = cleanedCmd.match(/^sudo\s+run\s+charizhi(?:\s+(\S+))?$/i);

              if (idMatch) {
                if (sqlCipherMode) {
                  setCmdOut([
                    'locked: disable sqlCipherMode to run charizhi in decrypted sudo-admin mode',
                  ]);
                } else {
                  setActiveTool('charizhi');
                  setCmdOut(
                    idMatch[1] ? await runCharizhiByEventId(idMatch[1], events, accessedHosts) : await runCharizhiAllHosts(hosts, accessedHosts)
                  );
                }
                setCmd('');
                return;
              }

              if (/^(charizhi|查日志)$/i.test(cleanedCmd)) {
                if (sqlCipherMode) {
                  setCmdOut([
                    'locked: disable sqlCipherMode to run charizhi in decrypted sudo-admin mode',
                  ]);
                } else {
                  setActiveTool('charizhi');
                  setCmdOut(await runCharizhiAllHosts(hosts, accessedHosts));
                }
                setCmd('');
                return;
              }

              if (/^sudo\s+run\s+yanmi\b/i.test(cleanedCmd)) {
                setActiveTool('yanmi');
              }

              setCmdOut(runYanmiCommand(cleanedCmd, isAdmin).lines);
              setCmd('');
            }}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <span style={{ color: '#4ade80' }}>{activeTool}&gt;</span>
            <input
              id="saoscan-yanmi-cmd"
              name="saoscan-yanmi-cmd"
              type="text"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              placeholder="打字"
              aria-label={`打字 sudo run ${activeTool} command`}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              autoComplete="off"
              style={{
                flex: 1,
                background: 'transparent',
                color: '#f4f4f5',
                border: 'none',
                outline: 'none',
                boxShadow: 'none',
                fontFamily: 'ui-monospace, monospace',
                fontSize: 11,
                caretColor: '#f4f4f5',
              }}
            />
          </form>
          {cmdOut.length > 0 && (
            <pre
              style={{
                margin: '4px 0 0',
                color: '#a1a1aa',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
              }}
            >
              {cmdOut.join('\n')}
            </pre>
          )}
        </div>
      )}
    </>
  );
}


