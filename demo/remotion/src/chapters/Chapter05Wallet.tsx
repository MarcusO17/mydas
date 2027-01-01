import React from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  COLORS,
  EASE_OUT,
  EditorialHeader,
  ElevatedCard,
  fadeWindow,
  MONO,
  StudioStage,
  TiltedFrame,
  useAppFonts,
  usePop,
} from '../shared';

export const Chapter05Wallet: React.FC = () => {
  useAppFonts();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  // Beat 1 (0.0s - 5.6s): Procedural card engine + live Wallet view
  const b1 = fadeWindow(t, 0.2, 5.8, 0.45);
  const ry1 = interpolate(t, [0.2, 5.8], [-6, 4], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });
  const cardLift = usePop(1.25);

  // Beat 2 (5.4s - 11.0s): Billing alerts & SHA-256 content-addressed statements
  const b2 = fadeWindow(t, 5.4, 10.9, 0.45);
  const s1 = usePop(5.9);
  const s2 = usePop(6.45);
  const s3 = usePop(7.0);

  return (
    <StudioStage index="05" section="Card Engine, Alerts & Statements">
      {/* Beat 1: Procedural textures */}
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
            title="Procedural cards, zero external assets."
            body="Every card surface is drawn mathematically on a local canvas using seeded Perlin noise and fractional Brownian motion. Pick sage swirl, frosted paper, or antique foil, regenerate seeds, or dial in custom hex gradients completely offline."
            maxWidth={480}
            y={(1 - b1) * 16}
          />

          <div style={{ position: 'relative', width: 1080, height: 640 }}>
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <TiltedFrame width={1040} height={585} rotateX={3} rotateY={ry1} scale={1 - cardLift * 0.04}>
                <Img
                  src={staticFile('wallet.png')}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
              </TiltedFrame>
            </div>

            {cardLift > 0.01 && (
              <div
                style={{
                  position: 'absolute',
                  right: 28,
                  bottom: 18,
                  width: 410,
                  opacity: cardLift,
                  transform: `translate3d(0, ${(1 - cardLift) * 28}px, 0) rotateY(-6deg) scale(${0.92 + cardLift * 0.08})`,
                }}
              >
                <ElevatedCard src="components/widget-wallet-card.png" style={{ borderRadius: 18 }} />
              </div>
            )}
          </div>
        </AbsoluteFill>
      )}

      {/* Beat 2: Wallet alerts & content-addressed statements */}
      {b2 > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b2,
            padding: '108px 84px 72px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 64,
          }}
        >
          <EditorialHeader
            title="Due-date alerts and verified PDF statements."
            body="Each credit card tracks its own billing cycle, statement closing day, and payment due alert on the dashboard. Attached statements are stored locally and hashed with SHA-256 so duplicate uploads are detected automatically."
            maxWidth={510}
            y={(1 - b2) * 16}
          />

          <div style={{ width: 980, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Step 1 */}
            <div
              style={{
                opacity: s1,
                transform: `translate3d(0, ${(1 - s1) * 14}px, 0)`,
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 16,
                padding: '22px 26px',
                boxShadow: COLORS.shadowSoft,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: 19, fontWeight: 700, marginBottom: 4 }}>
                  Statement Closing Date
                </div>
                <div style={{ fontSize: 16, color: COLORS.secondary }}>
                  Automatically calculates each card&apos;s billing window from your ledger postings.
                </div>
              </div>
              <div style={{ fontFamily: MONO, fontSize: 16, color: COLORS.blue, fontWeight: 600 }}>
                DAY 22
              </div>
            </div>

            {/* Step 2 */}
            <div
              style={{
                opacity: s2,
                transform: `translate3d(0, ${(1 - s2) * 14}px, 0)`,
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 16,
                padding: '22px 26px',
                boxShadow: COLORS.shadowSoft,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: 19, fontWeight: 700, marginBottom: 4 }}>
                  Payment Due Alert
                </div>
                <div style={{ fontSize: 16, color: COLORS.secondary }}>
                  Surfaces upcoming card balances right at the top of Overview before interest accrues.
                </div>
              </div>
              <div style={{ fontFamily: MONO, fontSize: 16, color: COLORS.amber, fontWeight: 600 }}>
                DUE IN 5D
              </div>
            </div>

            {/* Step 3 */}
            <div
              style={{
                opacity: s3,
                transform: `translate3d(0, ${(1 - s3) * 14}px, 0)`,
                backgroundColor: COLORS.surface,
                border: `1px solid ${COLORS.accentBorder}`,
                borderRadius: 16,
                padding: '22px 26px',
                boxShadow: COLORS.shadow,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: 19, fontWeight: 700 }}>
                  SHA-256 Statement Archive
                </div>
                <div style={{ fontFamily: MONO, fontSize: 14, color: COLORS.accent, fontWeight: 600 }}>
                  deduplicated locally
                </div>
              </div>
              <div style={{ fontFamily: MONO, fontSize: 14, color: COLORS.muted }}>
                data/attachments/9f2c7a4e…81b3.pdf · linked to ledger event ID
              </div>
            </div>
          </div>
        </AbsoluteFill>
      )}
    </StudioStage>
  );
};
