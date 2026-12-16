import { configureStore } from "@reduxjs/toolkit";
import counterReducer from "@/features/counterSlice";
import presentationReducer, {
  setSidesShown,
} from "@/features/presentationSlice";
import maskingReducer from "@/features/maskingSlice";
import optionReducer, { SAVED_OPTION_KEYS } from "@/features/optionSlice";
import { LAST_USED } from "@/features/settings/settingsCatalog";
import {
  chosenValue,
  subscribeSettings,
} from "@/features/settings/settingsStore";
import { keepSavedFromStore } from "@/lib/savedChoice";
import { SHOWN_SIDES_KEY, SIDES } from "@/lib/shownSides";

const store = configureStore({
  reducer: {
    counter: counterReducer,
    presentation: presentationReducer,
    masking: maskingReducer,
    options: optionReducer,
  },
});

// Choices kept in this browser. The slices start from the same keys.
keepSavedFromStore(
  store,
  SHOWN_SIDES_KEY,
  (state) => state.presentation.panelConfig.open,
);
keepSavedFromStore(
  store,
  SAVED_OPTION_KEYS.sliceBrowserWidth,
  (state) => state.options.sliceBrowserWidth,
);
keepSavedFromStore(
  store,
  SAVED_OPTION_KEYS.tomo,
  (state) => state.options.tomo,
);
keepSavedFromStore(store, SAVED_OPTION_KEYS.decimation, (state) => ({
  decimate: state.options.decimate,
  persistent: state.options.persistent,
}));

// Settings > Panels applies at once: a side whose start was just changed is
// shown or hidden to match. "Last used" leaves it as it is.
let sideStarts = SIDES.map(({ setting }) => chosenValue(setting));
subscribeSettings(() => {
  const before = sideStarts;
  sideStarts = SIDES.map(({ setting }) => chosenValue(setting));
  const changed = SIDES.map(({ id }, index) => [id, sideStarts[index]]).filter(
    ([, start], index) => start !== before[index] && start !== LAST_USED,
  );
  if (changed.length > 0) {
    store.dispatch(setSidesShown(Object.fromEntries(changed)));
  }
});

export default store;
