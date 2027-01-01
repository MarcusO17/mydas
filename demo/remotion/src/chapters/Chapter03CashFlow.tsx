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
  EditorialHeader,
  ElevatedCard,
  fadeWindow,
  StudioStage,
  TiltedFrame,
  useAppFonts,
  usePop,
} from '../shared';

export const Chapter03CashFlow: React.FC = () => {
  useAppFonts();
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  // Beat 1 (0.0s - 5.2s): Full Sankey view with live hover clip (2s) then crisp resting frame
  const b1 = fadeWindow(t, 0.2, 5.4, 0.4);
  const ry1 = interpolate(t, [0.2, 5.4], [-6, 3], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: (x) => 1 - Math.pow(1 - x, 3),
  });

  // Beat 2 (5.0s - 10.0s): Honest imbalance + Items/Groups sync between Sankey & Donut
  const b2 = fadeWindow(t, 5.0, 9.9, 0.4);
  const sankeyPop = usePop(5.25);
  const donutPop = usePop(5.5);

  return (
    <StudioStage index="03" section="Cash Flow">
      {/* Beat 1: Full Sankey geometry & flow */}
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
            title="Follow every ringgit from source to spend."
            body="The 3-column flow diagram is a custom SVG built with cubic Bézier ribbons tucked flush beneath each node—no gaps, no clipped labels, and higher-chroma palettes tuned separately for light and dark mode."
            maxWidth={480}
            y={(1 - b1) * 16}
          />

          <div style={{ position: 'relative', width: 1080, height: 608 }}>
            <Sequence from={Math.round(0.2 * fps)} durationInFrames={Math.round(2.0 * fps)} layout="none">
              <TiltedFrame width={1080} height={608} rotateX={3} rotateY={ry1} bg="#F5F5F4">
                <OffthreadVideo
                  src={staticFile('clips/sankey-flow.mp4')}
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
              </TiltedFrame>
            </Sequence>

            {t >= 2.15 && (
              <TiltedFrame width={1080} height={608} rotateX={3} rotateY={ry1} bg="#FFFFFF">
                <img
                  src={staticFile('sankey.png')}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
              </TiltedFrame>
            )}
          </div>
        </AbsoluteFill>
      )}

      {/* Beat 2: Honest imbalance + synchronized Items | Groups view */}
      {b2 > 0.001 && (
        <AbsoluteFill
          style={{
            opacity: b2,
            padding: '108px 84px 72px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 34,
          }}
        >
          <EditorialHeader
            title="No synthetic padding when you overspend."
            body="If outflows exceed income for a period, mydas does not invent a fake rollover ribbon to make the bars look even. Both the Sankey and the spending donut stay synchronized to the same Items | Groups toggle."
            maxWidth={960}
            y={(1 - b2) * 14}
          />

          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 36,
              perspective: 1600,
            }}
          >
            <div
              style={{
                width: 980,
                opacity: sankeyPop,
                transform: `translate3d(0, ${(1 - sankeyPop) * 24}px, 0) rotateY(4deg)`,
              }}
            >
              <ElevatedCard src="components/widget-sankey.png" />
            </div>
            <div
              style={{
                width: 560,
                opacity: donutPop,
                transform: `translate3d(0, ${(1 - donutPop) * 28}px, 0) rotateY(-5deg)`,
              }}
            >
              <ElevatedCard src="components/widget-spending-donut.png" />
            </div>
          </div>
        </AbsoluteFill>
      )}
    </StudioStage>
  );
};
