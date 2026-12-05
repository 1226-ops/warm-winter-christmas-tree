import { useEffect, useRef } from 'react';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from '@mediapipe/tasks-vision';

interface GestureControllerProps {
  enabled: boolean;
  debugMode: boolean;
  onGesture: (state: 'CHAOS' | 'FORMED') => void;
  onMove: (azimuthDelta: number, pitchDelta: number) => void;
  onStatus: (status: string) => void;
}

export function GestureController({
  enabled,
  debugMode,
  onGesture,
  onMove,
  onStatus,
}: GestureControllerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const debugRef = useRef(debugMode);
  debugRef.current = debugMode;

  useEffect(() => {
    if (!enabled) {
      onMove(0, 0);
      onStatus('手势未开启');
      return;
    }

    let cancelled = false;
    let recognizer: GestureRecognizer | null = null;
    let rafId = 0;
    let stream: MediaStream | null = null;

    const predictWebcam = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (recognizer && video && canvas && video.videoWidth > 0) {
        const results = recognizer.recognizeForVideo(video, performance.now());
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (debugRef.current) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (results.landmarks) {
              const drawer = new DrawingUtils(ctx);
              for (const landmarks of results.landmarks) {
                drawer.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, {
                  color: '#ffd875',
                  lineWidth: 2,
                });
                drawer.drawLandmarks(landmarks, { color: '#5eead4', lineWidth: 1 });
              }
            }
          } else {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }
        }

        if (results.gestures.length > 0) {
          const top = results.gestures[0][0];
          if (top.score > 0.45) {
            if (top.categoryName === 'Open_Palm') {
              onGesture('CHAOS');
              onStatus('手势识别：张开手掌（散开）');
            } else if (top.categoryName === 'Closed_Fist') {
              onGesture('FORMED');
              onStatus('手势识别：握紧拳头（聚合）');
            }
          }
          if (results.landmarks.length > 0) {
            const wrist = results.landmarks[0][0];
            const azSpeed = (0.5 - wrist.x) * 0.11;
            const polSpeed = (wrist.y - 0.5) * 0.04;
            onMove(
              Math.abs(azSpeed) > 0.008 ? azSpeed : 0,
              Math.abs(polSpeed) > 0.006 ? polSpeed : 0
            );
          }
        } else {
          onMove(0, 0);
          onStatus('手势就绪：请面向摄像头伸出手掌');
        }
      }

      rafId = requestAnimationFrame(predictWebcam);
    };

    const setup = async () => {
      onStatus('正在加载 AI 手势模型...');
      try {
        const vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm'
        );
        if (cancelled) return;
        recognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
        });
        if (cancelled) return;

        onStatus('正在请求摄像头权限...');
        if (!navigator.mediaDevices?.getUserMedia) {
          onStatus('浏览器不支持摄像头访问');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          onStatus('手势就绪：张掌散开 / 握拳聚合 / 移动旋转');
          predictWebcam();
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '模型或摄像头初始化失败';
          onStatus(`手势不可用：${msg}`);
        }
      }
    };

    setup();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      onMove(0, 0);
      if (stream) {
        stream.getTracks().forEach((tr) => tr.stop());
      }
      if (recognizer) {
        recognizer.close();
      }
    };
  }, [enabled, onGesture, onMove, onStatus]);

  if (!enabled) return null;

  return (
    <>
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        style={{
          opacity: debugMode ? 0.65 : 0,
          position: 'fixed',
          top: 16,
          right: 16,
          width: debugMode ? 240 : 1,
          borderRadius: 10,
          border: debugMode ? '1px solid rgba(255,216,117,0.45)' : 'none',
          zIndex: debugMode ? 40 : -1,
          pointerEvents: 'none',
          transform: 'scaleX(-1)',
        }}
      />
      <canvas
        ref={canvasRef}
        style={{
          position: 'fixed',
          top: 16,
          right: 16,
          width: debugMode ? 240 : 1,
          height: debugMode ? 'auto' : 1,
          zIndex: debugMode ? 41 : -1,
          pointerEvents: 'none',
          transform: 'scaleX(-1)',
        }}
      />
    </>
  );
}
