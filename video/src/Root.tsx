import type React from "react";
import { Composition, Still } from "remotion";
import { FPS, H, master, submission, W } from "./films.ts";
import { Film } from "./Film.tsx";
import { MediaStills } from "./Media.tsx";
import { Thumbnail } from "./Thumbnail.tsx";

export const Root: React.FC = () => (
  <>
    <Composition id="Submission60" component={Film} durationInFrames={Math.round(submission.dur * FPS)} fps={FPS} width={W} height={H} defaultProps={{ film: submission }} />
    <Composition id="Master120" component={Film} durationInFrames={Math.round(master.dur * FPS)} fps={FPS} width={W} height={H} defaultProps={{ film: master }} />
    <Still id="Thumbnail" component={Thumbnail} width={W} height={H} />
    <MediaStills />
  </>
);
