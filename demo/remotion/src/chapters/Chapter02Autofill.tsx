import React from 'react';
import {
  AbsoluteFill,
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

const FULL_TRIGRAMS = ['zus', 'us ', 's c', ' co', 'cof', 'off', 'ffe', 'fee'];
const MATCHED = new Set([0, 1, 2, 3, 4]);

export const Chapter02Autofill: React.FC = () => {
  useAppFonts();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  // Beat 1 (0.0s - 5.2s): Live Quick Entry clip
  const b1 = fadeWindow(t, 0.2, 5.4, 0.4);
  const ry1 = interpolate(t, [0.2, 5.4], [-8, 3], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  // Beat 2 (5.0s - 12.0s): Trigram matching + entity consolidation explained visually
  const b2 = fadeWindow(t, 5.0, 11.9, 0.45);
  const tokPop = usePop(5.55);
  const matchProgress = interpolate(t, [6.4, 8.2], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });
  const consPop = usePop(7.7);

  return (
    <StudioStage index="02" section="Local Autofill & Trigram Matching">
      {/* Beat 1: Live autofill clip */}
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
            title="Instant autofill, without sending data anywhere."
            body="As you type a merchant name, mydas searches your own past transactions locally using SQLite FTS5. It fills in the cleaned payee, category, and account automatically and shows how confident the match is."
            maxWidth={470}
            y={(1 - b1) * 16}
          />

          <Sequence from={Math.round(0.2 * fps)} durationInFrames={Math.round(5.2 * fps)} layout="none">
            <TiltedFrame width={1080} height={675} rotateX={3} rotateY={ry1} bg="#F5F5F4">
              <OffthreadVideo
                src={staticFile('clips/ledger-entry.mp4')}
                muted
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              />
            </TiltedFrame>
          </Sequence>
        </AbsoluteFill>
      )}

      {/* Beat 2: Trigram matching + entity consolidation diagram */}
      {b2 > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b2,
            padding: '110px 84px 72px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 64,
          }}
        >
          <EditorialHeader
            title="Why trigram matching handles messy bank text."
            body="SQLite slices each name into overlapping 3-character chunks. Even partial typing, typos, or branch codes still overlap with past entries—consolidating noisy strings like ZUS*KB-04 into one clean payee on Tab."
            maxWidth={510}
            y={(1 - b2) * 16}
          />

          <div style={{ width: 990, display: 'flex', flexDirection: 'column', gap: 22 }}>
            {/* Trigram slicer card */}
            <div
              style={{
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 18,
                boxShadow: COLORS.shadow,
                padding: '28px 32px',
                display: 'flex',
                flexDirection: 'column',
                gap: 20,
                opacity: tokPop,
                transform: `translate3d(0, ${(1 - tokPop) * 16}px, 0)`,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 18, fontWeight: 700 }}>3-character index chunks</span>
                <span style={{ fontFamily: MONO, fontSize: 15, color: COLORS.accent }}>
                  query: &quot;zus cof&quot;
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {FULL_TRIGRAMS.map((tri, idx) => {
                  const isMatch = MATCHED.has(idx);
                  const lit = isMatch ? matchProgress : 0;
                  return (
                    <div
                      key={idx}
                      style={{
                        fontFamily: MONO,
                        fontSize: 22,
                        fontWeight: 600,
                        padding: '12px 18px',
                        borderRadius: 10,
                        border:
                          lit > 0.3
                            ? `1px solid ${COLORS.accent}`
                            : '1px solid rgba(20,20,20,0.12)',
                        backgroundColor:
                          lit > 0.3 ? COLORS.accentSoft : 'rgba(20,20,20,0.03)',
                        color: lit > 0.3 ? COLORS.accent : COLORS.secondary,
                        transform: `scale(${1 + lit * 0.04})`,
                      }}
                    >
                      &quot;{tri}&quot;
                    </div>
                  );
                })}
              </div>

              <div style={{ fontFamily: MONO, fontSize: 15, color: COLORS.muted }}>
                5 of 8 chunks overlap → ranked by match frequency and recency
              </div>
            </div>

            {/* Entity consolidation card */}
            <div
              style={{
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 18,
                boxShadow: COLORS.shadowSoft,
                padding: '24px 32px',
                display: 'grid',
                gridTemplateColumns: '1fr auto 1fr',
                gap: 24,
                alignItems: 'center',
                opacity: consPop,
                transform: `translate3d(0, ${(1 - consPop) * 14}px, 0)`,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: COLORS.muted }}>
                  Raw bank strings
                </div>
                {['ZUS*KB-04 KL', 'ZUS COFFEE SDN BHD', 'zus cof'].map((s) => (
                  <div
                    key={s}
                    style={{
                      fontFamily: MONO,
                      fontSize: 16,
                      padding: '7px 12px',
                      borderRadius: 8,
                      backgroundColor: 'rgba(20,20,20,0.04)',
                      color: COLORS.secondary,
                    }}
                  >
                    {s}
                  </div>
                ))}
              </div>

              <div style={{ fontFamily: MONO, fontSize: 28, color: COLORS.accent }}>→</div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: COLORS.muted }}>
                  Consolidated entity
                </div>
                <div
                  style={{
                    padding: '16px 20px',
                    borderRadius: 12,
                    border: `1px solid ${COLORS.accentBorder}`,
                    backgroundColor: COLORS.accentSoft,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 22, fontWeight: 700, color: COLORS.ink }}>
                    ZUS Coffee
                  </div>
                  <div style={{ fontFamily: MONO, fontSize: 15, color: COLORS.accent }}>
                    Dining · TNG eWallet · 99%
                  </div>
                </div>
              </div>
            </div>
          </div>
        </AbsoluteFill>
      )}
    </StudioStage>
  );
};
