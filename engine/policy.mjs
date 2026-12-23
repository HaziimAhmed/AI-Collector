// Safety settings that no command-line option can change. Changing one needs the
// owner's approval.

export const POLICY = Object.freeze({
  pageReading: false, // F4 is search-only
  // The highest F4 stage the owner has approved.
  //   0: build and check only. Claude Code is never started.
  //   1: Claude Code may be started, pointed at the recorder on this computer.
  //   2 to 5: real AI calls, as in docs/f4-test-plan.md.
  approvedStage: 1, // Stage 2 relocked 2026-12-11; running it needs a new approval
});
