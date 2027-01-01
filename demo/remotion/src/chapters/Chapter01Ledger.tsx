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

const SQLITE_ITEMS = [
  { label: 'tables', value: 'events · postings · accounts · categories · budget_targets · documents' },
  { label: 'search', value: 'merchant_fts (FTS5 · trigram) · merchant_groups · autofill_model' },
  { label: 'views', value: 'v_ledger_entries · v_budget_vs_actual · v_unbudgeted_spend' },
];

export const Chapter01Ledger: React.FC = () => {
  useAppFonts();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  // Beat 1 (0.0s - 5.9s): Live light-mode Ledger app demo
  const b1 = fadeWindow(t, 0.2, 5.95, 0.4);
  const ry1 = interpolate(t, [0.2, 5.95], [-7, 3], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });
  const rx1 = interpolate(t, [0.2, 5.95], [3, -1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_OUT,
  });

  // Beat 2 (5.55s - 12.5s): Technical storage & embedded SQLite architecture
  const b2 = fadeWindow(t, 5.55, 12.4, 0.45);
  const pipePop = usePop(6.05);
  const row1 = usePop(6.85);
  const row2 = usePop(7.35);
  const sumPop = usePop(7.95);
  const schemaPop = usePop(8.6);

  return (
    <StudioStage index="01" section="Ledger & Embedded SQLite">
      {/* Beat 1: Live Ledger demo in the app */}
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
            title="Every transaction in one calm ledger."
            body="Browse your full history with running balances, search across payees, categories, and tags, or filter by account. Corrections write new void events so your audit trail stays intact."
            maxWidth={470}
            y={(1 - b1) * 16}
          />

          <Sequence
            from={Math.round(0.2 * fps)}
            durationInFrames={Math.round(5.65 * fps)}
            layout="none"
          >
            <TiltedFrame width={1080} height={675} rotateX={rx1} rotateY={ry1} bg="#F5F5F4">
              <OffthreadVideo
                src={staticFile('clips/ledger-demo.mp4')}
                muted
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              />
            </TiltedFrame>
          </Sequence>
        </AbsoluteFill>
      )}

      {/* Beat 2: Technical storage model — ledger.jsonl -> embedded node:sqlite */}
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
            title="Stored append-only. Indexed in SQLite."
            body="Writes append validated double-entry events to ledger.jsonl with O_APPEND and fsync. Embedded node:sqlite (DatabaseSync) projects them into normalized tables, views, and FTS5—delete index.sqlite anytime and it rebuilds from line 1."
            maxWidth={510}
            y={(1 - b2) * 16}
          />

          <div style={{ width: 990, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Architecture pipeline: ledger.jsonl -> drift check -> index.sqlite */}
            <div
              style={{
                opacity: pipePop,
                transform: `translate3d(0, ${(1 - pipePop) * 14}px, 0)`,
                display: 'grid',
                gridTemplateColumns: '1fr auto 1fr',
                gap: 18,
                alignItems: 'stretch',
              }}
            >
              <div
                style={{
                  backgroundColor: COLORS.surface,
                  border: COLORS.border,
                  borderRadius: 16,
                  padding: '20px 24px',
                  boxShadow: COLORS.shadowSoft,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontFamily: MONO, fontSize: 17, fontWeight: 600 }}>
                    ledger.jsonl
                  </span>
                  <span style={{ fontFamily: MONO, fontSize: 12, color: COLORS.muted }}>
                    source of truth
                  </span>
                </div>
                <div style={{ fontFamily: MONO, fontSize: 14, color: COLORS.secondary }}>
                  O_APPEND + fsync · ULID · exact decimals
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: '0 6px',
                }}
              >
                <span style={{ fontFamily: MONO, fontSize: 22, color: COLORS.accent, lineHeight: 1 }}>
                  →
                </span>
                <span style={{ fontFamily: MONO, fontSize: 11, color: COLORS.muted }}>
                  indexEvent()
                </span>
              </div>

              <div
                style={{
                  backgroundColor: COLORS.surface,
                  border: `1px solid ${COLORS.accentBorder}`,
                  borderRadius: 16,
                  padding: '20px 24px',
                  boxShadow: COLORS.shadowSoft,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontFamily: MONO, fontSize: 17, fontWeight: 600, color: COLORS.accent }}>
                    index.sqlite
                  </span>
                  <span style={{ fontFamily: MONO, fontSize: 12, color: COLORS.accent }}>
                    node:sqlite
                  </span>
                </div>
                <div style={{ fontFamily: MONO, fontSize: 14, color: COLORS.secondary }}>
                  DatabaseSync · rebuilds on count/id drift
                </div>
              </div>
            </div>

            {/* Double-entry postings projection card */}
            <div
              style={{
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 18,
                boxShadow: COLORS.shadow,
                padding: '24px 30px',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderBottom: '1px solid rgba(20,20,20,0.08)',
                  paddingBottom: 12,
                }}
              >
                <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 600 }}>
                  ZUS Coffee · txn.posted → postings
                </span>
                <span style={{ fontFamily: MONO, fontSize: 13, color: COLORS.muted }}>
                  ON DELETE CASCADE
                </span>
              </div>

              <div
                style={{
                  opacity: row1,
                  transform: `translate3d(0, ${(1 - row1) * 12}px, 0)`,
                  display: 'grid',
                  gridTemplateColumns: '1fr 120px 150px',
                  alignItems: 'center',
                  padding: '12px 16px',
                  borderRadius: 10,
                  backgroundColor: COLORS.greenSoft,
                  fontFamily: MONO,
                  fontSize: 16,
                }}
              >
                <span style={{ color: COLORS.ink }}>Expense:Dining</span>
                <span style={{ color: COLORS.green, fontWeight: 600 }}>DEBIT</span>
                <span style={{ textAlign: 'right', fontWeight: 600 }}>+15.90 MYR</span>
              </div>

              <div
                style={{
                  opacity: row2,
                  transform: `translate3d(0, ${(1 - row2) * 12}px, 0)`,
                  display: 'grid',
                  gridTemplateColumns: '1fr 120px 150px',
                  alignItems: 'center',
                  padding: '12px 16px',
                  borderRadius: 10,
                  backgroundColor: 'rgba(20,20,20,0.04)',
                  fontFamily: MONO,
                  fontSize: 16,
                }}
              >
                <span style={{ color: COLORS.ink }}>Asset:TNG_eWallet</span>
                <span style={{ color: COLORS.secondary, fontWeight: 600 }}>CREDIT</span>
                <span style={{ textAlign: 'right', fontWeight: 600 }}>−15.90 MYR</span>
              </div>

              <div
                style={{
                  opacity: sumPop,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingTop: 10,
                  borderTop: '1px solid rgba(20,20,20,0.08)',
                  fontFamily: MONO,
                  fontSize: 14,
                }}
              >
                <span style={{ color: COLORS.muted }}>validateEvent(&#123; requireBalanced: true &#125;)</span>
                <span style={{ color: COLORS.accent, fontWeight: 600 }}>
                  15.90 − 15.90 = 0.00
                </span>
              </div>
            </div>

            {/* Embedded SQLite schema summary */}
            <div
              style={{
                opacity: schemaPop,
                transform: `translate3d(0, ${(1 - schemaPop) * 12}px, 0)`,
                backgroundColor: COLORS.surface,
                border: COLORS.border,
                borderRadius: 16,
                boxShadow: COLORS.shadowSoft,
                padding: '18px 26px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              {SQLITE_ITEMS.map((item) => (
                <div
                  key={item.label}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '88px 1fr',
                    gap: 12,
                    alignItems: 'center',
                    fontFamily: MONO,
                    fontSize: 13.5,
                  }}
                >
                  <span
                    style={{
                      color: COLORS.accent,
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      fontSize: 12,
                      letterSpacing: '0.04em',
                    }}
                  >
                    {item.label}
                  </span>
                  <span style={{ color: COLORS.secondary }}>{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        </AbsoluteFill>
      )}
    </StudioStage>
  );
};
