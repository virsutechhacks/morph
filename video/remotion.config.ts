import { Config } from "@remotion/cli/config";

// Bounded for an 8 GB laptop; raise --concurrency on a render host (e.g. SageMaker).
Config.setConcurrency(2);
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(92);
Config.setCodec("h264");
Config.setCrf(16);
Config.setPixelFormat("yuv420p");
