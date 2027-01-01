import React, { useEffect, useState } from 'react';
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);

const COLORS = {
  bg: '#F6F4EF',
  ink: '#141414',
  muted: '#6E6A63',
  accent: '#5F1EEC',
  shadow: '0 24px 60px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.05)',
  border: '1px solid rgba(20, 20, 20, 0.07)',
};

const SANS = '"Plus Jakarta Sans", system-ui, sans-serif';
const MONO = '"Reddit Mono", ui-monospace, monospace';

const FONT_CSS = `
@font-face {
  font-family: "Plus Jakarta Sans";
  src: url("${staticFile('fonts/plus-jakarta-400.woff2')}") format("woff2");
  font-weight: 400;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: "Plus Jakarta Sans";
  src: url("${staticFile('fonts/plus-jakarta-600.woff2')}") format("woff2");
  font-weight: 600;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: "Plus Jakarta Sans";
  src: url("${staticFile('fonts/plus-jakarta-700.woff2')}") format("woff2");
  font-weight: 700;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: "Reddit Mono";
  src: url("${staticFile('fonts/reddit-mono-400.woff2')}") format("woff2");
  font-weight: 400;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: "Reddit Mono";
  src: url("${staticFile('fonts/reddit-mono-600.woff2')}") format("woff2");
  font-weight: 600;
  font-style: normal;
  font-display: block;
}
`;

const KineticLine: React.FC<{
  text: string;
  sub?: string;
  alpha: number;
  yOffset?: number;
  size?: number;
}> = ({ text, sub, alpha, yOffset = 0, size = 112 }) => (
  <AbsoluteFill
    style={{
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'column',
      gap: 18,
      opacity: alpha,
      transform: `translate3d(0, ${yOffset}px, 0)`,
      pointerEvents: 'none',
    }}
  >
    <div
      style={{
        fontFamily: SANS,
        fontSize: size,
        fontWeight: 700,
        letterSpacing: '-0.045em',
        lineHeight: 0.96,
        color: COLORS.ink,
        textAlign: 'center',
      }}
    >
      {text}
    </div>
    {sub && (
      <div
        style={{
          fontFamily: MONO,
          fontSize: 20,
          fontWeight: 400,
          letterSpacing: '-0.01em',
          color: COLORS.muted,
          textAlign: 'center',
        }}
      >
        {sub}
      </div>
    )}
  </AbsoluteFill>
);

const ElevatedCard: React.FC<{
  src: string;
  style?: React.CSSProperties;
}> = ({ src, style }) => (
  <div
    style={{
      borderRadius: 16,
      overflow: 'hidden',
      boxShadow: COLORS.shadow,
      border: COLORS.border,
      backgroundColor: '#FFFFFF',
      ...style,
    }}
  >
    <Img
      src={staticFile(src)}
      style={{ width: '100%', height: 'auto', display: 'block' }}
    />
  </div>
);

export const MydasPromo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const [fontHandle] = useState(() => delayRender('Loading local app fonts'));

  useEffect(() => {
    Promise.all([
      document.fonts.load('400 20px "Plus Jakarta Sans"'),
      document.fonts.load('600 40px "Plus Jakarta Sans"'),
      document.fonts.load('700 112px "Plus Jakarta Sans"'),
      document.fonts.load('400 20px "Reddit Mono"'),
      document.fonts.load('600 20px "Reddit Mono"'),
    ])
      .then(() => continueRender(fontHandle))
      .catch(() => continueRender(fontHandle));
  }, [fontHandle]);

  const pop = (startFrame: number) =>
    spring({
      frame: Math.max(0, frame - startFrame),
      fps,
      config: { stiffness: 260, damping: 28, mass: 0.8 },
    });

  const fadeWindow = (s: number, e: number, pad = 0.14) =>
    interpolate(t, [s, s + pad, e - pad, e], [0, 1, 1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: EASE_OUT,
    });

  // --- Beat 1: Local-First Hook (0.0s - 1.8s) ---
  const b1Word1 = t >= 0.0 && t < 0.62 ? 1 : 0;
  const b1Word2 = t >= 0.62 && t < 1.2 ? 1 : 0;
  const b1Word3 = t >= 1.2 && t < 1.82 ? 1 : 0;

  // --- Beat 2: Ledger-First (1.6s - 5.0s) ---
  const b2TitleAlpha = fadeWindow(1.6, 2.45, 0.12);
  const b2ClipAlpha = fadeWindow(2.25, 3.85, 0.14);
  const b2RowsAlpha = fadeWindow(3.65, 5.0, 0.14);
  const b2RowsX = interpolate(t, [3.65, 5.0], [42, -24], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  // --- Beat 3: KPI Pop-Out (4.8s - 7.6s) ---
  const b3TitleAlpha = fadeWindow(4.8, 5.55, 0.12);
  const b3CardsAlpha = fadeWindow(5.35, 7.6, 0.14);
  const k1 = pop(Math.round(5.4 * fps));
  const k2 = pop(Math.round(5.4 * fps) + 4);
  const k3 = pop(Math.round(5.4 * fps) + 8);

  // --- Beat 4: Mental Models (7.4s - 10.6s) ---
  const b4TitleAlpha = fadeWindow(7.4, 8.35, 0.14);
  const b4ClipAlpha = fadeWindow(8.15, 10.6, 0.14);

  // --- Beat 5: Modularity (10.4s - 13.6s) ---
  const b5TitleAlpha = fadeWindow(10.4, 11.2, 0.12);
  const b5StageAlpha = fadeWindow(11.0, 13.6, 0.14);
  const m1 = pop(Math.round(11.05 * fps));
  const m2 = pop(Math.round(11.05 * fps) + 5);
  const m3 = pop(Math.round(11.05 * fps) + 10);

  // --- Outro (13.4s - 15.0s) ---
  const outAlpha = interpolate(t, [13.4, 13.65, 15.0], [0, 1, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bg,
        fontFamily: SANS,
        color: COLORS.ink,
        overflow: 'hidden',
      }}
    >
      <style>{FONT_CSS}</style>

      {/* Subtle warm vignette */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse 80% 70% at 50% 45%, rgba(255,255,255,0.55) 0%, rgba(246,244,239,0) 75%)',
        }}
      />

      {/* Beat 1: Word-by-word kinetic slam */}
      {b1Word1 > 0 && <KineticLine text="YOUR MONEY." alpha={1} size={126} />}
      {b1Word2 > 0 && <KineticLine text="YOUR MACHINE." alpha={1} size={120} />}
      {b1Word3 > 0 && (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
          <div
            style={{
              fontSize: 126,
              fontWeight: 700,
              letterSpacing: '-0.045em',
              color: COLORS.accent,
            }}
          >
            LOCAL-FIRST.
          </div>
        </AbsoluteFill>
      )}

      {/* Beat 2a: Ledger headline */}
      {b2TitleAlpha > 0.001 && (
        <KineticLine
          text="ONE APPEND-ONLY LEDGER."
          sub="Single source of truth · Exact decimal math"
          alpha={b2TitleAlpha}
          yOffset={(1 - b2TitleAlpha) * 20}
          size={88}
        />
      )}

      {/* Beat 2b: Whole-app Quick Entry clip with smooth 3D tilt-in (zero cropping) */}
      <Sequence from={Math.round(2.25 * fps)} durationInFrames={Math.round(1.65 * fps)}>
        <AbsoluteFill
          style={{
            opacity: b2ClipAlpha,
            alignItems: 'center',
            justifyContent: 'center',
            perspective: 1600,
          }}
        >
          <div
            style={{
              width: 1360,
              height: 850,
              borderRadius: 18,
              overflow: 'hidden',
              boxShadow: COLORS.shadow,
              border: COLORS.border,
              backgroundColor: '#F5F5F4',
              transform: `rotateX(${interpolate(t, [2.25, 3.85], [5, -1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })}deg) rotateY(${interpolate(t, [2.25, 3.85], [-9, 4], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })}deg) scale(${interpolate(t, [2.25, 3.85], [0.94, 1.0], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })})`,
            }}
          >
            <OffthreadVideo
              src={staticFile('clips/ledger-entry.mp4')}
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                display: 'block',
              }}
            />
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* Beat 2c: Sliding raw ledger rows */}
      {b2RowsAlpha > 0.001 && (
        <AbsoluteFill style={{ opacity: b2RowsAlpha, alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: 1460, transform: `translate3d(${b2RowsX}px, 0, 0)` }}>
            <ElevatedCard src="components/ledger-rows.png" />
          </div>
        </AbsoluteFill>
      )}

      {/* Beat 3a: Headline */}
      {b3TitleAlpha > 0.001 && (
        <KineticLine
          text="SEE WHERE IT GOES."
          alpha={b3TitleAlpha}
          yOffset={(1 - b3TitleAlpha) * 18}
          size={108}
        />
      )}

      {/* Beat 3b: 3 Isolated KPI Cards popping out in 4-frame stagger */}
      {b3CardsAlpha > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b3CardsAlpha,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 28,
            padding: '0 100px',
          }}
        >
          <div
            style={{
              width: 470,
              opacity: k1,
              transform: `translate3d(0, ${(1 - k1) * 44}px, 0) scale(${0.9 + k1 * 0.1})`,
            }}
          >
            <ElevatedCard src="components/kpi-net-cashflow.png" />
          </div>
          <div
            style={{
              width: 470,
              opacity: k2,
              transform: `translate3d(0, ${(1 - k2) * 44}px, 0) scale(${0.9 + k2 * 0.1})`,
            }}
          >
            <ElevatedCard src="components/kpi-total-spent.png" />
          </div>
          <div
            style={{
              width: 470,
              opacity: k3,
              transform: `translate3d(0, ${(1 - k3) * 44}px, 0) scale(${0.9 + k3 * 0.1})`,
            }}
          >
            <ElevatedCard src="components/kpi-savings-rate.png" />
          </div>
        </AbsoluteFill>
      )}

      {/* Beat 4a: Mental Models headline */}
      {b4TitleAlpha > 0.001 && (
        <KineticLine
          text="YOUR MENTAL MODELS."
          sub="Items. Groups. Custom categories."
          alpha={b4TitleAlpha}
          yOffset={(1 - b4TitleAlpha) * 18}
          size={98}
        />
      )}

      {/* Beat 4b: Whole-app mental models clip with smooth 3D morph sweep (zero cropping) */}
      <Sequence from={Math.round(8.15 * fps)} durationInFrames={Math.round(2.5 * fps)}>
        <AbsoluteFill
          style={{
            opacity: b4ClipAlpha,
            alignItems: 'center',
            justifyContent: 'center',
            perspective: 1600,
          }}
        >
          <div
            style={{
              width: 1360,
              height: 850,
              borderRadius: 18,
              overflow: 'hidden',
              boxShadow: COLORS.shadow,
              border: COLORS.border,
              backgroundColor: '#F5F5F4',
              transform: `rotateX(${interpolate(t, [8.15, 10.6], [4, -2], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })}deg) rotateY(${interpolate(t, [8.15, 10.6], [8, -7], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })}deg) scale(${interpolate(t, [8.15, 10.6], [0.95, 1.01], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })})`,
            }}
          >
            <OffthreadVideo
              src={staticFile('clips/mental-models.mp4')}
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                display: 'block',
              }}
            />
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* Beat 5a: Modularity headline */}
      {b5TitleAlpha > 0.001 && (
        <KineticLine
          text="MODULAR BY DESIGN."
          alpha={b5TitleAlpha}
          yOffset={(1 - b5TitleAlpha) * 18}
          size={108}
        />
      )}

      {/* Beat 5b: Airy 3-piece composition gently tilting in 3D space */}
      {b5StageAlpha > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b5StageAlpha,
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 88px',
            perspective: 1600,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 36,
              width: '100%',
              transform: `rotateX(${interpolate(t, [11.0, 13.6], [4, 0], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })}deg) rotateY(${interpolate(t, [11.0, 13.6], [-5, 4], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: EASE_OUT,
              })}deg)`,
            }}
          >
            <div
              style={{
                width: 820,
                opacity: m1,
                transform: `translate3d(0, ${(1 - m1) * 38}px, 0) scale(${0.92 + m1 * 0.08})`,
              }}
            >
              <ElevatedCard src="components/widget-sankey.png" />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 28, width: 520 }}>
              <div
                style={{
                  opacity: m2,
                  transform: `translate3d(0, ${(1 - m2) * 34}px, 0) scale(${0.92 + m2 * 0.08})`,
                }}
              >
                <ElevatedCard src="components/widget-spending-donut.png" />
              </div>
              <div
                style={{
                  width: 390,
                  alignSelf: 'center',
                  opacity: m3,
                  transform: `translate3d(0, ${(1 - m3) * 34}px, 0) scale(${0.92 + m3 * 0.08})`,
                }}
              >
                <ElevatedCard src="components/widget-wallet-card.png" style={{ borderRadius: 18 }} />
              </div>
            </div>
          </div>
        </AbsoluteFill>
      )}

      {/* Outro (13.4s - 15.0s) */}
      {outAlpha > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: outAlpha,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div style={{ fontSize: 108, fontWeight: 700, letterSpacing: '-0.045em', lineHeight: 1 }}>
            mydas
          </div>
          <div style={{ fontFamily: MONO, fontSize: 22, color: COLORS.muted }}>
            github.com/MarcusO17/mydas
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
