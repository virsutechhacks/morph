import type React from "react";
import { AbsoluteFill, Audio, getStaticFiles, Sequence, staticFile } from "remotion";
import { FPS, type Film as FilmData } from "./films.ts";
import { SceneView } from "./scenes.tsx";

/** Renders a film from its scene list. The mixed, mastered soundtrack is attached when present. */
export const Film: React.FC<{ film: FilmData }> = ({ film }) => {
  const mix = `audio/mix/${film.id}.wav`;
  const hasMix = getStaticFiles().some((f) => f.name === mix);
  return (
    <AbsoluteFill style={{ background: "#050608" }}>
      {film.scenes.map((s, i) => (
        <Sequence key={i} from={Math.round(s.from * FPS)} durationInFrames={Math.round(s.dur * FPS)} name={`${i} ${s.kind}`}>
          <SceneView s={s} />
        </Sequence>
      ))}
      {hasMix && <Audio src={staticFile(mix)} />}
    </AbsoluteFill>
  );
};
