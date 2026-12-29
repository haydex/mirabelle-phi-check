/**
 * The floating fruit's frames. She is drawn on the page, outside the Studio
 * that shows her speed under its stage's, so the two can be compared; her
 * own frame-rate label reads them too (AssistantLauncher).
 */
import { createFrameCounter } from "@/lib/frameCounter";

export const floatingFrames = createFrameCounter();
