import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { lastQrDiag, scanVideoFrame, stopLocalCamera } from './qrDecoder';

interface CameraModalProps {
  onClose: () => void;
  onDecoded: (text: string) => void;
  buttonStyle: CSSProperties;
}

export default function CameraModal({ onClose, onDecoded, buttonStyle }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState('正在请求摄像头权限...');

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('当前地址不支持摄像头，请使用 http://localhost:5173');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
  video: {
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    facingMode: { ideal: 'environment' },
    advanced: [
      { focusMode: 'continuous' } as MediaTrackConstraintSet,
      { exposureMode: 'continuous' } as MediaTrackConstraintSet,
    ],
  },
  audio: false,
});
        if (cancelled) {
          stopLocalCamera(stream);
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStatus('已连接（纯本地画面，不上传）');
      } catch (err) {
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        setStatus(`无法打开摄像头：${msg}`);
      }
    }

    boot();

    return () => {
      cancelled = true;
      stopLocalCamera(streamRef.current);
      streamRef.current = null;
    };
  }, []);

      async function handleGrab() {
    if (!videoRef.current) return;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }

    setStatus('正在采样解码（最多 10 帧）...');

    for (let attempt = 0; attempt < 10; attempt++) {
      const frame = scanVideoFrame(videoRef.current, canvasRef.current);
      if (frame) {
        onDecoded(frame.text);
        onClose();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 90));
    }

    setStatus(`未识别：${lastQrDiag || 'no frame data'}`);
  }


  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
      }}
    >
      <div
        style={{
          background: '#0a0a0c',
          border: '1px solid #2e2e38',
          borderRadius: 12,
          padding: 14,
          display: 'grid',
          gap: 10,
          width: 340,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
          <span>本地摄像头扫码</span>
          <button type="button" onClick={onClose} style={buttonStyle}>
            关闭
          </button>
        </div>

                <div
          style={{
            position: 'relative',
            width: '100%',
            height: 220,
            borderRadius: 8,
            overflow: 'hidden',
            background: '#000',
          }}
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />

          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                position: 'relative',
                width: 156,
                height: 156,
                boxShadow: '0 0 0 999px rgba(0, 0, 0, 0.36)',
                borderRadius: 6,
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: 18,
                  height: 18,
                  borderTop: '2px solid #4ade80',
                  borderLeft: '2px solid #4ade80',
                  borderTopLeftRadius: 6,
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  width: 18,
                  height: 18,
                  borderTop: '2px solid #4ade80',
                  borderRight: '2px solid #4ade80',
                  borderTopRightRadius: 6,
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  width: 18,
                  height: 18,
                  borderBottom: '2px solid #4ade80',
                  borderLeft: '2px solid #4ade80',
                  borderBottomLeftRadius: 6,
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  bottom: 0,
                  right: 0,
                  width: 18,
                  height: 18,
                  borderBottom: '2px solid #4ade80',
                  borderRight: '2px solid #4ade80',
                  borderBottomRightRadius: 6,
                }}
              />
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleGrab}
          title="炼 · 提取并解码当前帧 (Extract / Bake)"
          aria-label="炼 · 提取并解码当前帧"
          style={{
            ...buttonStyle,
            width: '100%',
            padding: '21px 28px',
            borderRadius: 14,
            border: '1px solid #2e2e38',
            background: '#050505',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            fontSize: 26,
            fontWeight: 600,
          }}
        >
          <img
            src="/炼.JPG"
            alt="炼"
            style={{
              width: 150,
              height: 150,
              objectFit: 'contain',
              mixBlendMode: 'screen',
            }}
          />
          <span>炼 · 提取解码</span>
        </button>
setStatus(`未识别：${lastQrDiag || 'no frame data'}`);
        <div style={{ fontSize: 11, color: '#a1a1aa', overflowWrap: 'anywhere' }}>{status}</div>
      </div>
    </div>
  );
}