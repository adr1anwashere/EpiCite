import React from "react";
import { Composition } from "remotion";
import "./fonts.css";
import { SmokeTest } from "./SmokeTest";
import { EpiCiteDemo } from "./EpiCiteDemo";
import cutlist from "./cutlist.json";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="SmokeTest"
        component={SmokeTest}
        durationInFrames={60}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="EpiCiteDemo"
        component={EpiCiteDemo}
        durationInFrames={cutlist.totalFrames}
        fps={cutlist.fps}
        width={1920}
        height={1080}
      />
    </>
  );
};
