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
  fadeWindow,
  MONO,
  StudioStage,
  TiltedFrame,
  useAppFonts,
  usePop,
} from '../shared';

const LENSES = [
  {
    name: '50 / 30 / 20',
    desc: 'Needs, wants, and savings grouped as three simple ratios.',
    color: COLORS.accent,
    soft: COLORS.accentSoft,
  },
  {
    name: 'Zero-Based Envelopes',
    desc: 'Every incoming ringgit assigned a job before the month starts.',
    color: COLORS.blue,
    soft: COLORS.blueSoft,
  },
  {
    name: 'No-Budget Tracking',
    desc: 'Skip monthly caps entirely—just observe cash flow and trends.',
    color: COLORS.green,
    soft: COLORS.greenSoft,
  },
];

export const Chapter06MentalModels: React.FC = () => {
  useAppFonts();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  // Beat 1 (0.0s - 5.6s): One ledger -> interchangeable mental models diagram
  const b1 = fadeWindow(t, 0.2, 5.8, 0.45);
  const activeIdx = t < 2.2 ? 0 : t < 3.9 ? 1 : 2;
  const c0 = usePop(0.7);
  const c1 = usePop(1.0);
  const c2 = usePop(1.3);
  const pops = [c0, c1, c2];

  // Beat 2 (5.4s - 10.0s): Future roadmap framed cleanly beside Overview
  const b2 = fadeWindow(t, 5.4, 9.9, 0.45);
  const ry = interpolate(t, [5.4, 9.9], [-6, 3], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  return (
    <StudioStage index="06" section="Mental Models (Next)">
      {/* Beat 1: Interchangeable lenses over one immutable ledger */}
      {b1 > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b1,
            padding: '108px 84px 72px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 64,
          }}
        >
          <EditorialHeader
            title="One ledger. Any mental model."
            body="Not everyone thinks about money the same way. Because category groups and budgeting rules sit on top of an immutable ledger, future views can reinterpret the exact same history without forcing a migration."
            maxWidth={510}
            y={(1 - b1) * 16}
          />

          <div style={{ width: 980, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              style={{
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 14,
                padding: '18px 24px',
                boxShadow: COLORS.shadowSoft,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontFamily: MONO,
              }}
            >
              <span style={{ fontSize: 16, fontWeight: 600 }}>ledger.jsonl</span>
              <span style={{ fontSize: 14, color: COLORS.muted }}>
                unchanged · single source of truth
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', fontFamily: MONO, fontSize: 20, color: COLORS.muted }}>
              ↓
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {LENSES.map((lens, idx) => {
                const isActive = idx === activeIdx;
                return (
                  <div
                    key={lens.name}
                    style={{
                      opacity: pops[idx],
                      transform: `translate3d(${isActive ? 8 : 0}px, ${(1 - pops[idx]) * 14}px, 0)`,
                      backgroundColor: isActive ? lens.soft : COLORS.surface,
                      border: isActive ? `1px solid ${lens.color}` : COLORS.border,
                      borderRadius: 16,
                      padding: '22px 26px',
                      boxShadow: isActive ? COLORS.shadow : COLORS.shadowSoft,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 4, color: COLORS.ink }}>
                        {lens.name}
                      </div>
                      <div style={{ fontSize: 16, color: COLORS.secondary }}>{lens.desc}</div>
                    </div>
                    <div
                      style={{
                        fontFamily: MONO,
                        fontSize: 14,
                        fontWeight: 600,
                        color: isActive ? lens.color : COLORS.muted,
                      }}
                    >
                      {isActive ? 'active lens' : 'ready'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </AbsoluteFill>
      )}

      {/* Beat 2: Built to evolve */}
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
          <EditorialHeader
            title="Built to evolve without lock-in."
            body="Multi-currency books, account transfer graphs, and richer budgeting lenses are planned as layers over the same local event stream. Your financial record stays readable, portable, and yours for decades."
            maxWidth={480}
            y={(1 - b2) * 16}
          />

          <TiltedFrame width={1040} height={585} rotateX={3} rotateY={ry} bg="#FFFFFF">
            <Img
              src={staticFile('dashboard.png')}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
            />
          </TiltedFrame>
        </AbsoluteFill>
      )}
    </StudioStage>
  );
};
