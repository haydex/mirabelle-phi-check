import { configureStore } from "@reduxjs/toolkit";
import counterReducer from "@/features/counterSlice";
import presentationReducer, {
  SIDE_PANELS_OPEN_KEY,
} from "@/features/presentationSlice";
import maskingReducer from "@/features/maskingSlice";
import optionReducer, { SAVED_OPTION_KEYS } from "@/features/optionSlice";
import { keepSavedFromStore } from "@/lib/savedChoice";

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
  SIDE_PANELS_OPEN_KEY,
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

export default store;
