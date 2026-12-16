import {
  INITIAL_COLOUR_PICK_STATE,
  useColourPickStore,
} from '@/features/colour/colour-pick'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import {
  INITIAL_CLICK_SELECT_STATE,
  useClickSelectStore,
} from '@/store/click-select-store'
import { INITIAL_CURSOR_STATE, useCursorStore } from '@/store/cursor-store'
import {
  INITIAL_ENGINE_SURFACE_STATE,
  useEngineSurfaceStore,
} from '@/store/engine-surface-store'
import { INITIAL_LIBRARY_STATE, useLibraryStore } from '@/store/library-store'
import {
  INITIAL_PENDING_EDITS_STATE,
  usePendingEditsStore,
} from '@/store/pending-edits-store'
import {
  INITIAL_PIPELINE_STATE,
  usePipelineStore,
} from '@/store/pipeline-store'
import {
  INITIAL_PAINTED_AREA_STATE,
  usePaintedAreaStore,
} from '@/store/painted-area-store'
import {
  INITIAL_GENERATIVE_FILL_STATE,
  useGenerativeFillStore,
} from '@/store/generative-fill-store'
import { INITIAL_TOOL_RUN_STATE, useToolRunStore } from '@/store/tool-run-store'
import { INITIAL_UI_STATE, useUiStore } from '@/store/ui-store'
import { INITIAL_UPLOAD_STATE, useUploadStore } from '@/store/upload-store'

/** Puts every store back as it starts, so a test begins from nothing. */
export function resetStores(): void {
  useUiStore.setState(INITIAL_UI_STATE)
  usePipelineStore.setState(INITIAL_PIPELINE_STATE)
  useLibraryStore.setState(INITIAL_LIBRARY_STATE)
  usePendingEditsStore.setState(INITIAL_PENDING_EDITS_STATE)
  useUploadStore.setState(INITIAL_UPLOAD_STATE)
  useColourPickStore.setState(INITIAL_COLOUR_PICK_STATE)
  useBrowserPictureStore.getState().forgetAllPictures()
  useEngineSurfaceStore.setState(INITIAL_ENGINE_SURFACE_STATE)
  useCursorStore.setState(INITIAL_CURSOR_STATE)
  useClickSelectStore.setState(INITIAL_CLICK_SELECT_STATE)
  usePaintedAreaStore.setState(INITIAL_PAINTED_AREA_STATE)
  useGenerativeFillStore.setState(INITIAL_GENERATIVE_FILL_STATE)
  useToolRunStore.setState(INITIAL_TOOL_RUN_STATE)
}
