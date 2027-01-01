import React from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  COLORS,
  EASE_OUT,
  EditorialHeader,
  fadeWindow,
  MONO,
  StudioStage,
  TiltedFrame,
  useAppFonts,
  usePop,
} from '../shared';

export const Chapter04Categories: React.FC = () => {
  useAppFonts();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  // Beat 1 (0.0s - 5.2s): Unified Groups canvas
  const b1 = fadeWindow(t, 0.2, 5.4, 0.4);
  const ry1 = interpolate(t, [0.2, 5.4], [-7, 4], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  // Beat 2 (5.0s - 10.0s): Non-destructive renaming + live sync across charts
  const b2 = fadeWindow(t, 5.0, 9.9, 0.4);
  const metaPop = usePop(5.45);
  const ry2 = interpolate(t, [5.0, 9.9], [6, -4], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  return (
    <StudioStage index="04" section="Flexible Categories">
      {/* Beat 1: Unified canvas */}
      {b1 > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b1,
            padding: '108px 84px 72px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 56,
          }}
        >
          <EditorialHeader
            title="Organize money on one open canvas."
            body="Income, savings, and spending groups sit side by side instead of being locked into separate silos. Drag categories between groups, pick custom colors, or switch between the visual canvas and an optional monthly table."
            maxWidth={470}
            y={(1 - b1) * 16}
          />

          <TiltedFrame width={1080} height={608} rotateX={3} rotateY={ry1} bg="#FFFFFF">
            <Img
              src={staticFile('categories.png')}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
            />
          </TiltedFrame>
        </AbsoluteFill>
      )}

      {/* Beat 2: Metadata-only renaming + live cross-page update */}
      {b2 > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b2,
            padding: '108px 84px 72px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 56,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 28, maxWidth: 480 }}>
            <EditorialHeader
              title="Rename freely without rewriting history."
              body="Custom display labels and group assignments live in configuration metadata—never mutating your historical ledger postings. Regroup once and every chart across the app updates immediately."
              maxWidth={480}
              y={(1 - b2) * 16}
            />

            <div
              style={{
                opacity: metaPop,
                transform: `translate3d(0, ${(1 - metaPop) * 12}px, 0)`,
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 14,
                padding: '18px 22px',
                boxShadow: COLORS.shadowSoft,
                fontFamily: MONO,
                fontSize: 15,
                lineHeight: 1.7,
                color: COLORS.secondary,
              }}
            >
              <div>
                <span style={{ color: COLORS.muted }}>ledger key: </span>
                <span style={{ color: COLORS.ink, fontWeight: 600 }}>Expense:Dining</span>
              </div>
              <div>
                <span style={{ color: COLORS.muted }}>display label: </span>
                <span style={{ color: COLORS.accent, fontWeight: 600 }}>&quot;Food &amp; Coffee&quot;</span>
              </div>
              <div>
                <span style={{ color: COLORS.muted }}>group: </span>
                <span style={{ color: COLORS.ink }}>Everyday Living</span>
              </div>
            </div>
          </div>

          <div style={{ position: 'relative', width: 1060, height: 600 }}>
            <Sequence from={Math.round(5.0 * fps)} durationInFrames={Math.round(2.75 * fps)} layout="none">
              <TiltedFrame width={1060} height={600} rotateX={3} rotateY={ry2} bg="#F5F5F4">
                <OffthreadVideo
                  src={staticFile('clips/mental-models.mp4')}
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
              </TiltedFrame>
            </Sequence>
            {t >= 7.7 && (
              <TiltedFrame width={1060} height={600} rotateX={3} rotateY={ry2} bg="#FFFFFF">
                <Img
                  src={staticFile('dashboard.png')}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
              </TiltedFrame>
            )}
          </div>
        </AbsoluteFill>
      )}
    </StudioStage>
  );
};
