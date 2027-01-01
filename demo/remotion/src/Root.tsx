import React from 'react';
import { Composition } from 'remotion';
import { MydasPromo } from './MydasPromo';
import { Chapter01Ledger } from './chapters/Chapter01Ledger';
import { Chapter02Autofill } from './chapters/Chapter02Autofill';
import { Chapter03CashFlow } from './chapters/Chapter03CashFlow';
import { Chapter04Categories } from './chapters/Chapter04Categories';
import { Chapter05Wallet } from './chapters/Chapter05Wallet';
import { Chapter06MentalModels } from './chapters/Chapter06MentalModels';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="MydasPromo"
        component={MydasPromo}
        durationInFrames={900}
        fps={60}
        width={1920}
        height={1080}
      />
      <Composition
        id="Chapter01Ledger"
        component={Chapter01Ledger}
        durationInFrames={750}
        fps={60}
        width={1920}
        height={1080}
      />
      <Composition
        id="Chapter02Autofill"
        component={Chapter02Autofill}
        durationInFrames={720}
        fps={60}
        width={1920}
        height={1080}
      />
      <Composition
        id="Chapter03CashFlow"
        component={Chapter03CashFlow}
        durationInFrames={600}
        fps={60}
        width={1920}
        height={1080}
      />
      <Composition
        id="Chapter04Categories"
        component={Chapter04Categories}
        durationInFrames={600}
        fps={60}
        width={1920}
        height={1080}
      />
      <Composition
        id="Chapter05Wallet"
        component={Chapter05Wallet}
        durationInFrames={660}
        fps={60}
        width={1920}
        height={1080}
      />
      <Composition
        id="Chapter06MentalModels"
        component={Chapter06MentalModels}
        durationInFrames={600}
        fps={60}
        width={1920}
        height={1080}
      />
    </>
  );
};
