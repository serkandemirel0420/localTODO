const SPACE_PRESS_WINDOW_MS = 450;

type SpacePress = { index: number; text: string; time: number };

export function createQuickMenuShortcut() {
  let firstPress: SpacePress | null = null;

  return {
    reset() {
      firstPress = null;
    },

    change(previousText: string, nextText: string, cursor: number, time: number) {
      const pending = firstPress;
      firstPress = null;

      // Each press must arrive as its own edit. A paste of two spaces is one edit.
      if (nextText.length !== previousText.length + 1) return null;

      if (pending && pending.text === previousText && time - pending.time <= SPACE_PRESS_WINDOW_MS) {
        const { index } = pending;
        const before = previousText.slice(0, index);
        const after = previousText.slice(index + 1);
        // Mobile keyboards can substitute a period and space on the second press.
        if (nextText === `${before}  ${after}` || nextText === `${before}. ${after}`) {
          return { cursor: index, text: before + after };
        }
      }

      const isSpaceInsertion = (index: number) => nextText[index] === ' '
        && previousText === nextText.slice(0, index) + nextText.slice(index + 1);
      let index = cursor;
      if (!isSpaceInsertion(index)) {
        // Selection and text events can arrive in either order. Find the single edit.
        index = 0;
        while (index < previousText.length && previousText[index] === nextText[index]) index += 1;
      }
      if (isSpaceInsertion(index)) firstPress = { index, text: nextText, time };
      return null;
    },
  };
}
