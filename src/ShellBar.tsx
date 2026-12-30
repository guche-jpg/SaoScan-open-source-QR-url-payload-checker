import { useState, type CSSProperties, type FormEvent } from 'react';
import { runYanmiCommand } from './yanmi';

interface ShellBarProps {
  buttonStyle: CSSProperties;
  isAdmin: boolean;
  onAdminUnlock?: (unlocked: boolean) => void;
}

const DEMO_ADMIN_PASS = 'BuDaoChangChengFeiHaoHan';

export default function ShellBar({ buttonStyle, isAdmin, onAdminUnlock }: ShellBarProps) {
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [note, setNote] = useState(
    isAdmin ? '本地演示模式已解锁（非服务端鉴权）' : '输入口令解锁本地 admin 视图'
  );
  const [cmd, setCmd] = useState('');
  const [cmdOut, setCmdOut] = useState<string[]>([]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isAdmin) {
      setPassword('');
      setCmd('');
      setCmdOut([]);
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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setCmdOut(runYanmiCommand(cmd, isAdmin).lines);
              setCmd('');
            }}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <span style={{ color: '#4ade80' }}>yanmi&gt;</span>
                        <input
              type="text"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              placeholder="打字 sudo run yanmi <candidate>"
              aria-label="打字 sudo run yanmi command"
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