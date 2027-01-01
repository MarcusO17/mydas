import React, { useEffect, useState } from 'react';
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);

export const COLORS = {
  bg: '#F6F4EF',
  surface: '#FFFFFF',
  ink: '#141414',
  secondary: '#524F49',
  muted: '#7B766E',
  accent: '#5F1EEC',
  accentSoft: 'rgba(95, 30, 236, 0.10)',
  accentBorder: 'rgba(95, 30, 236, 0.28)',
  green: '#0F766E',
  greenSoft: 'rgba(15, 118, 110, 0.10)',
  blue: '#2563EB',
  blueSoft: 'rgba(37, 99, 235, 0.10)',
  amber: '#B45309',
  amberSoft: 'rgba(180, 83, 9, 0.10)',
  border: '1px solid rgba(20, 20, 20, 0.09)',
  shadow: '0 26px 68px rgba(0, 0, 0, 0.09), 0 2px 6px rgba(0, 0, 0, 0.05)',
  shadowSoft: '0 14px 36px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04)',
};

export const SANS = '"Plus Jakarta Sans", system-ui, sans-serif';
export const MONO = '"Reddit Mono", ui-monospace, monospace';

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

export function useAppFonts() {
  const [fontHandle] = useState(() => delayRender('Loading local app fonts'));

  useEffect(() => {
    Promise.all([
      document.fonts.load('400 22px "Plus Jakarta Sans"'),
      document.fonts.load('600 32px "Plus Jakarta Sans"'),
      document.fonts.load('700 64px "Plus Jakarta Sans"'),
      document.fonts.load('400 18px "Reddit Mono"'),
      document.fonts.load('600 18px "Reddit Mono"'),
    ])
      .then(() => continueRender(fontHandle))
      .catch(() => continueRender(fontHandle));
  }, [fontHandle]);
}

export function fadeWindow(t: number, start: number, end: number, pad = 0.4) {
  return interpolate(t, [start, start + pad, end - pad, end], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });
}

export function usePop(startSec: number, stiffness = 170, damping = 26) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({
    frame: Math.max(0, frame - Math.round(startSec * fps)),
    fps,
    config: { stiffness, damping, mass: 0.9 },
  });
}

export const StudioStage: React.FC<{
  index: string;
  section: string;
  children: React.ReactNode;
}> = ({ index, section, children }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const t = frame / fps;
  const total = durationInFrames / fps;

  // Seamless loop fade at very start and end of each clip
  const loopAlpha = interpolate(t, [0, 0.35, total - 0.35, total], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  // Subtle progress bar along the bottom edge
  const progress = Math.min(1, Math.max(0, frame / Math.max(1, durationInFrames - 1)));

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

      {/* Soft editorial light radial */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse 85% 75% at 50% 42%, rgba(255,255,255,0.65) 0%, rgba(246,244,239,0) 76%)',
        }}
      />

      <AbsoluteFill style={{ opacity: loopAlpha }}>
        {/* Minimal top masthead */}
        <div
          style={{
            position: 'absolute',
            top: 44,
            left: 84,
            right: 84,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            zIndex: 20,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.03em' }}>
              mydas
            </span>
            <span style={{ color: 'rgba(20,20,20,0.2)', fontSize: 18 }}>/</span>
            <span
              style={{
                fontFamily: MONO,
                fontSize: 15,
                color: COLORS.muted,
                letterSpacing: '0.01em',
              }}
            >
              {index} · {section}
            </span>
          </div>
          <div
            style={{
              fontFamily: MONO,
              fontSize: 14,
              color: COLORS.muted,
            }}
          >
            github.com/MarcusO17/mydas
          </div>
        </div>

        {children}

        {/* Quiet hairline progress rail */}
        <div
          style={{
            position: 'absolute',
            left: 84,
            right: 84,
            bottom: 36,
            height: 2,
            backgroundColor: 'rgba(20,20,20,0.08)',
            borderRadius: 99,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${progress * 100}%`,
              backgroundColor: COLORS.accent,
              opacity: 0.55,
            }}
          />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const EditorialHeader: React.FC<{
  title: string;
  body: string;
  alpha?: number;
  y?: number;
  maxWidth?: number;
}> = ({ title, body, alpha = 1, y = 0, maxWidth = 540 }) => (
  <div
    style={{
      maxWidth,
      opacity: alpha,
      transform: `translate3d(0, ${y}px, 0)`,
      display: 'flex',
      flexDirection: 'column',
      gap: 20,
    }}
  >
    <div
      style={{
        fontSize: 52,
        fontWeight: 700,
        letterSpacing: '-0.038em',
        lineHeight: 1.04,
        color: COLORS.ink,
      }}
    >
      {title}
    </div>
    <div
      style={{
        fontSize: 22,
        fontWeight: 400,
        lineHeight: 1.52,
        letterSpacing: '-0.01em',
        color: COLORS.secondary,
      }}
    >
      {body}
    </div>
  </div>
);

export const TiltedFrame: React.FC<{
  children: React.ReactNode;
  width: number;
  height?: number;
  rotateX?: number;
  rotateY?: number;
  scale?: number;
  y?: number;
  radius?: number;
  bg?: string;
}> = ({
  children,
  width,
  height,
  rotateX = 0,
  rotateY = 0,
  scale = 1,
  y = 0,
  radius = 16,
  bg = '#FFFFFF',
}) => (
  <div
    style={{
      perspective: 1700,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <div
      style={{
        width,
        height,
        borderRadius: radius,
        overflow: 'hidden',
        boxShadow: COLORS.shadow,
        border: COLORS.border,
        backgroundColor: bg,
        transform: `translate3d(0, ${y}px, 0) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(${scale})`,
      }}
    >
      {children}
    </div>
  </div>
);

export const ElevatedCard: React.FC<{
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
