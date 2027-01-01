import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties } from 'react';

import { documentAnimationDuration, evaluateDocumentAtTime, hasEnabledAnimationTracks } from '../animation/evaluate';
import { createEffect, EFFECT_KINDS, type EffectKind } from '../effects/defaults';
import {
  MAX_GRADIENT_STOPS, MIN_GRADIENT_STOPS, toGradientPaint, toSolidPaint, withAddedStop, withRemovedStop,
} from '../effects/paint-edit';
import { downloadAnimation, exportAnimation, isExportCancelled } from '../export/animation';
import { exportErrorMessage } from '../export/errors';
import { downloadPng, exportPng } from '../export/png';
import { clampZoom, wheelPixels, wheelZoomFactor, zoomAroundPoint, type ViewportPan } from '../geometry/viewport';
import { moveWarpHandle } from '../geometry/warp-handles';
import { createId } from '../lib/id';
import { duplicateElement } from '../model/duplicate';
import { createDefaultDocument, createDefaultTextElement, createStampElement, STAMP_LABELS } from '../model/defaults';
import {
  STAMP_GROUPS, STAMP_IDS, STAMP_IDS_BY_GROUP,
  type AnimationTrack, type Effect, type Gradient, type Paint, type Point, type Rgba, type ShapeElement, type StampId,
  type TextElement, type Transform, type WordWarpDocument,
} from '../model/types';
import { parseDocument } from '../model/schema';
import { applyGestureToBaseTransform } from '../geometry/gesture-transform';
import { applyInspectorAction, applyInspectorValue, buildInspector, createNativeAnimation, nativeAnimationKinds, type InspectorValue } from '../native/inspector';
import { InspectorFields, InspectorNumberInput, InspectorSectionControls, InspectorStackCard } from '../ui/InspectorControls';
import { stampAspect, stampOutline } from '../geometry/stamps';
import { rgbaToCss } from '../render/color';
import brandLogo from '../assets/brand/wordwarp-logo.png';
import { startAutosave, type AutosaveController } from '../persistence/autosave';
import {
  addProject, deleteSavedProject, loadActiveDocument, loadSavedProject, saveDocument, setActiveProject,
} from '../persistence/database';
import { downloadProjectFile, readProjectFile } from '../persistence/project-file';
import { applyPresetToElement, BUILT_IN_PRESETS } from '../presets/library';
import { previewTextFor } from '../presets/preview-text';
import {
  filterPresetLibrary, pickSurprisePreset, readFavouriteIds, toggleFavouriteId, writeFavouriteIds,
} from '../presets/discovery';
import { PRESET_CATEGORY_TABS } from '../presets/types';
import type { Preset, PresetFilter } from '../presets/types';
import { buildShareUrl, decodeShareFragment } from '../share/url';
import { subscribeToServiceWorkerUpdate, type ServiceWorkerUpdate } from '../service-worker-update';
import { documentStore, useDocumentStore } from '../state/document-store';
import { PRESET_SIZE_LABELS, PRESET_SIZES, useEditorStore } from '../state/editor-store';
import { holdToast, resumeToast, useUiStore } from '../state/ui-store';
import { type FontCatalogEntry } from '../text/fonts';
import { DocumentCanvas, type GestureKind } from '../ui/DocumentCanvas';
import { ExportCopyButton } from '../ui/ExportCopyButton';
import { FontPicker } from '../ui/FontPicker';
import { MotionTimeline } from '../ui/MotionTimeline';
import { PresetPreview } from '../ui/PresetPreview';
import { ProjectsDialog } from '../ui/ProjectsDialog';
import { RackResizer } from '../ui/RackResizer';
import { measureCanvasViewport, clampViewportPan } from '../ui/canvas-viewport';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

const presetCategories = PRESET_CATEGORY_TABS;
const BUILT_IN_PRESET_IDS = new Set(BUILT_IN_PRESETS.map((preset) => preset.id));

/** The side of the square viewBox a stamp's menu icon is drawn into. */
const STAMP_ICON_BOX = 40;
const stampPreviewPaths = Object.fromEntries(
  STAMP_IDS.map((shape) => [shape, stampPreviewPath(shape)]),
) as Record<StampId, string>;

/* Jellybean flavours come in bean-0 .. bean-6 in styles.css; cycle chips through them. */
const BEAN_COLOR_COUNT = 7;

/**
 * What an on-canvas drag calls itself in the history.
 *
 * Each gesture opens one transaction under its own merge key, so a resize that took forty pointer
 * moves is a single undo step, and undoing a rotation does not also undo the move before it.
 */
const GESTURE_LABELS: Record<GestureKind, string> = {
  move: 'Move element',
  scale: 'Resize element',
  rotate: 'Rotate element',
  skew: 'Slant element',
};

type ExportFormat = 'png' | 'apng' | 'gif';

/**
 * Store a zoom/pan change after keeping the artboard reachable in the live viewport.
 *
 * Wheel, pinch and toolbar zoom all go through here so they agree on limits and cannot leave
 * the artboard panned completely off screen.
 */
function applyBoundedViewport(
  viewport: HTMLElement | null,
  wrap: HTMLElement | null,
  nextZoom: number,
  nextPan: ViewportPan,
): void {
  const zoom = clampZoom(nextZoom);
  const metrics = viewport && wrap ? measureCanvasViewport(viewport, wrap) : null;
  const pan = metrics ? clampViewportPan(nextPan, zoom, metrics) : nextPan;
  const state = useEditorStore.getState();
  if (state.zoom === zoom && state.pan.x === pan.x && state.pan.y === pan.y) return;
  state.setZoomPan(zoom, pan);
}

function startEditorAutosave(): AutosaveController {
  const { pushToast, dismissToast } = useUiStore.getState();
  let autosaveToastId: string | null = null;
  return startAutosave(
    documentStore,
    (error) => {
      const message = error instanceof Error ? error.message : 'Autosave is unavailable';
      if (autosaveToastId) dismissToast(autosaveToastId);
      autosaveToastId = pushToast(message, 'error');
    },
    2000,
    {
      onSaved: () => {
        if (autosaveToastId) dismissToast(autosaveToastId);
        autosaveToastId = null;
      },
    },
  );
}

export function App() {
  const [activeExport, setActiveExport] = useState<{ format: ExportFormat; scale: number } | null>(null);
  const isExporting = activeExport !== null;
  const [inspectorTab, setInspectorTab] = useState<'object' | 'effects' | 'motion' | 'canvas'>('object');
  const [newAnimationKind, setNewAnimationKind] = useState<AnimationTrack['kind']>('pulse');
  const [expandedItem, setExpandedItem] = useState<string | null>(null);
  const [newEffectKind, setNewEffectKind] = useState<EffectKind>('stroke');
  const [stampMenuOpen, setStampMenuOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [presetQuery, setPresetQuery] = useState('');
  const [presetCategory, setPresetCategory] = useState<PresetFilter>('all');
  const [favouriteIds, setFavouriteIds] = useState<string[]>(() => readFavouriteIds(BUILT_IN_PRESET_IDS));
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');
  const [exportScale, setExportScale] = useState(2);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportPhase, setExportPhase] = useState<'rendering' | 'encoding' | null>(null);
  const [playRequested, setPlayRequested] = useState(false);
  const [animationTime, setAnimationTime] = useState(0);
  const [isHydrated, setIsHydrated] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [isStartingFresh, setIsStartingFresh] = useState(false);
  const [serviceWorkerUpdate, setServiceWorkerUpdate] = useState<ServiceWorkerUpdate | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [liveMessage, setLiveMessage] = useState('');
  const [warpEditingFor, setWarpEditingFor] = useState<string | null>(null);
  const animationTimeRef = useRef(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const gestureStartRef = useRef<{ elementId: string; base: Transform; evaluated: Transform } | null>(null);
  // A fresh document already wears Chrome Classic, so the first surprise should move away from it.
  const lastPresetIdRef = useRef<string | null>('chrome-classic');
  const nudgeAnnounceRef = useRef<number | null>(null);
  const pendingNudgeRef = useRef<{ id: string; name: string } | null>(null);
  const autosaveRef = useRef<AutosaveController | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pendingSearchFocus = useRef(false);
  const starterPointerFocusRef = useRef(false);
  const stampButtonRef = useRef<HTMLButtonElement>(null);
  const presetButtonRef = useRef<HTMLButtonElement>(null);
  const document = useDocumentStore((state) => state.document);
  const pastCount = useDocumentStore((state) => state.past.length);
  const futureCount = useDocumentStore((state) => state.future.length);
  const updateDocument = useDocumentStore((state) => state.updateDocument);
  const beginTransaction = useDocumentStore((state) => state.beginTransaction);
  const commitTransaction = useDocumentStore((state) => state.commitTransaction);
  const cancelTransaction = useDocumentStore((state) => state.cancelTransaction);
  const replaceDocument = useDocumentStore((state) => state.replaceDocument);
  const undo = useDocumentStore((state) => state.undo);
  const redo = useDocumentStore((state) => state.redo);
  const selectedElementId = useEditorStore((state) => state.selectedElementId);
  const starterTextId = useEditorStore((state) => state.starterTextId);
  const selectElement = useEditorStore((state) => state.selectElement);
  const startWithDefaultDocument = useEditorStore((state) => state.startWithDefaultDocument);
  const clearStarterText = useEditorStore((state) => state.clearStarterText);
  const zoom = useEditorStore((state) => state.zoom);
  const pan = useEditorStore((state) => state.pan);
  const setZoomPan = useEditorStore((state) => state.setZoomPan);
  const leftPanelOpen = useEditorStore((state) => state.leftPanelOpen);
  const rightPanelOpen = useEditorStore((state) => state.rightPanelOpen);
  const toggleLeftPanel = useEditorStore((state) => state.toggleLeftPanel);
  const toggleRightPanel = useEditorStore((state) => state.toggleRightPanel);
  const syncPanelsForViewport = useEditorStore((state) => state.syncPanelsForViewport);
  const viewportMode = useEditorStore((state) => state.viewportMode);
  const rackWidth = useEditorStore((state) => state.rackWidth);
  const setRackWidth = useEditorStore((state) => state.setRackWidth);
  const resetRackWidth = useEditorStore((state) => state.resetRackWidth);
  const presetSizeStep = useEditorStore((state) => state.presetSizeStep);
  const stepPresetSize = useEditorStore((state) => state.stepPresetSize);
  const toasts = useUiStore((state) => state.toasts);
  const pushToast = useUiStore((state) => state.pushToast);
  const dismissToast = useUiStore((state) => state.dismissToast);

  useEffect(() => {
    let stopped = false;
    void (async () => {
      await Promise.resolve();
      if (stopped) return;
      let shared: ReturnType<typeof decodeShareFragment> = null;
      try {
        try {
          shared = decodeShareFragment(window.location.hash);
        } catch (error) {
          clearShareFragment();
          pushToast(error instanceof Error ? error.message : 'Could not read the share link', 'error');
        }
        if (shared) {
          try {
            await addProject(shared);
          } catch (error) {
            // Keep the existing project editable if this browser has no room for another.
            if (stopped) return;
            shared = null;
            pushToast(error instanceof Error ? error.message : 'Could not open the share link', 'error');
          }
          if (stopped) return;
          clearShareFragment();
        }
        const restored = shared ?? await loadActiveDocument();
        if (stopped) return;
        if (restored) {
          replaceDocument(restored);
          selectElement(restored.elements[0]?.id ?? null);
          clearStarterText();
        }
        if (shared) pushToast('Opened a shared copy', 'success');
      } catch (error) {
        if (!stopped) setRestoreError(error instanceof Error ? error.message : 'Could not restore the document');
        return;
      }
      if (stopped) return;
      autosaveRef.current = startEditorAutosave();
      setIsHydrated(true);
    })();
    return () => {
      stopped = true;
      autosaveRef.current?.stop();
      autosaveRef.current = null;
    };
  }, [clearStarterText, pushToast, replaceDocument, selectElement]);

  useEffect(() => {
    if (!isHydrated) return;
    let stopped = false;
    const importSharedDocument = () => {
      void (async () => {
        let shared: ReturnType<typeof decodeShareFragment>;
        try {
          shared = decodeShareFragment(window.location.hash);
        } catch (error) {
          clearShareFragment();
          if (!stopped) pushToast(error instanceof Error ? error.message : 'Could not read the share link', 'error');
          return;
        }
        if (!shared) return;
        setIsImporting(true);
        try {
          await autosaveRef.current?.flush();
          if (stopped) return;
          await addProject(shared);
          if (stopped) return;
          autosaveRef.current?.stop();
          replaceDocument(shared);
          selectElement(shared.elements[0]?.id ?? null);
          clearStarterText();
          autosaveRef.current = startEditorAutosave();
          clearShareFragment();
          pushToast('Opened a shared copy', 'success');
        } catch (error) {
          if (!stopped) pushToast(error instanceof Error ? error.message : 'Could not open the share link', 'error');
        } finally {
          if (!stopped) setIsImporting(false);
        }
      })();
    };
    window.addEventListener('hashchange', importSharedDocument);
    return () => {
      stopped = true;
      window.removeEventListener('hashchange', importSharedDocument);
    };
  }, [clearStarterText, isHydrated, pushToast, replaceDocument, selectElement]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1051px)');
    const mobile = window.matchMedia('(max-width: 740px)');
    const sync = () => syncPanelsForViewport(window.innerWidth);
    sync();
    desktop.addEventListener('change', sync);
    mobile.addEventListener('change', sync);
    return () => {
      desktop.removeEventListener('change', sync);
      mobile.removeEventListener('change', sync);
    };
  }, [syncPanelsForViewport]);

  useEffect(() => subscribeToServiceWorkerUpdate((update) => setServiceWorkerUpdate(() => update)), []);

  // Wheel and trackpad gestures over the canvas viewport. Ctrl/Cmd + wheel is pinch-to-zoom on a
  // trackpad (and Ctrl+wheel on a mouse), anchored at the pointer; plain wheel or two-finger scroll
  // pans, with Shift turning a vertical wheel horizontal. Registered non-passive so the browser's
  // own page zoom and scroll never run while the pointer is over the canvas.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const state = useEditorStore.getState();
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (event.deltaY === 0) return;
        const pageSize = viewport.clientHeight || 800;
        const nextZoom = clampZoom(state.zoom * wheelZoomFactor(event.deltaY, event.deltaMode, pageSize));
        if (nextZoom === state.zoom) return;
        const metrics = measureCanvasViewport(viewport, wrap);
        if (!metrics) return;
        const anchorX = event.clientX - metrics.centerX;
        const anchorY = event.clientY - metrics.centerY;
        applyBoundedViewport(
          viewport,
          wrap,
          nextZoom,
          zoomAroundPoint(state.pan, state.zoom, nextZoom, anchorX, anchorY),
        );
        return;
      }
      const horizontalOnly = event.shiftKey && event.deltaX === 0;
      const dx = wheelPixels(
        horizontalOnly ? event.deltaY : event.deltaX,
        event.deltaMode,
        viewport.clientWidth || 800,
      );
      const dy = horizontalOnly
        ? 0
        : wheelPixels(event.deltaY, event.deltaMode, viewport.clientHeight || 800);
      if (dx === 0 && dy === 0) return;
      event.preventDefault();
      applyBoundedViewport(viewport, wrap, state.zoom, {
        x: state.pan.x - dx,
        y: state.pan.y - dy,
      });
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [isHydrated]);

  // A window or panel resize can leave a panned artboard outside its new bounds; pull it back.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let frame: number | null = null;
    const clamp = () => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const state = useEditorStore.getState();
      applyBoundedViewport(viewport, wrap, state.zoom, state.pan);
    };
    const schedule = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        clamp();
      });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(viewport);
    const wrap = wrapRef.current;
    if (wrap) observer?.observe(wrap);
    window.addEventListener('resize', schedule);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [isHydrated]);

  const hasAnimations = hasEnabledAnimationTracks(document);
  // Derived rather than synchronised: when the last enabled track goes, playback stops on its own.
  // An effect writing the flag back instead would leave a window where the loop is still
  // running behind a disabled button, and `react-hooks/set-state-in-effect` objects to the shape.
  const isPlaying = playRequested && hasAnimations;
  const animationDuration = documentAnimationDuration(document);
  useEffect(() => {
    if (!isPlaying) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const pauseForReducedMotion = () => {
      if (!reducedMotion.matches) return false;
      setPlayRequested(false);
      animationTimeRef.current = 0;
      setAnimationTime(0);
      pushToast('Animation preview is paused by reduced-motion preferences', 'info');
      return true;
    };
    if (pauseForReducedMotion()) return;
    reducedMotion.addEventListener('change', pauseForReducedMotion);
    const started = performance.now() - animationTimeRef.current * animationDuration * 1000;
    let frame = 0;
    const tick = (now: number) => {
      const nextTime = ((now - started) / (animationDuration * 1000)) % 1;
      animationTimeRef.current = nextTime;
      setAnimationTime(nextTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      reducedMotion.removeEventListener('change', pauseForReducedMotion);
    };
  }, [animationDuration, isPlaying, pushToast]);

  useEffect(() => {
    if (!leftPanelOpen || !pendingSearchFocus.current) return;
    pendingSearchFocus.current = false;
    window.document.getElementById('preset-search')?.focus();
  }, [leftPanelOpen]);

  useEffect(() => {
    if (!stampMenuOpen) return;
    const dismissStampMenu = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setStampMenuOpen(false);
      stampButtonRef.current?.focus();
    };
    window.addEventListener('keydown', dismissStampMenu, { capture: true });
    return () => window.removeEventListener('keydown', dismissStampMenu, { capture: true });
  }, [stampMenuOpen]);

  const selectedElement = document.elements.find((element) => element.id === selectedElementId);
  const selectedText = selectedElement?.type === 'text' ? selectedElement : null;
  const selectedShape = selectedElement?.type === 'shape' ? selectedElement : null;
  const selectionStatus = selectedElement
    ? `Selected ${selectedElement.name}, ${selectedElement.type === 'text' ? 'text' : 'stamp'} layer.`
    : 'No layer selected.';

  // Style cards sample the document's own word. Debounced so a typing burst renders one set of
  // card thumbnails rather than one per keystroke; the selected text layer wins, then the first
  // text layer, then the original "Ww" fallback.
  const rawPreviewText = previewTextFor(document, selectedElementId);
  const [previewText, setPreviewText] = useState(rawPreviewText);
  useEffect(() => {
    if (rawPreviewText === previewText) return;
    const timer = setTimeout(() => setPreviewText(rawPreviewText), 180);
    return () => clearTimeout(timer);
  }, [previewText, rawPreviewText]);
  const announce = (message: string) => {
    pendingNudgeRef.current = null;
    if (nudgeAnnounceRef.current !== null) {
      window.clearTimeout(nudgeAnnounceRef.current);
      nudgeAnnounceRef.current = null;
    }
    setLiveMessage(message);
  };

  const announcePendingNudge = () => {
    const pending = pendingNudgeRef.current;
    pendingNudgeRef.current = null;
    if (!pending) return;
    const latest = documentStore.getState().document.elements.find((element) => element.id === pending.id);
    if (!latest) return;
    setLiveMessage(`${pending.name} moved to ${Math.round(latest.transform.x)}, ${Math.round(latest.transform.y)}`);
  };

  const flushPendingNudge = () => {
    if (nudgeAnnounceRef.current !== null) {
      window.clearTimeout(nudgeAnnounceRef.current);
      nudgeAnnounceRef.current = null;
    }
    announcePendingNudge();
  };

  const onNudgeKeyUp = useEffectEvent((event: KeyboardEvent) => {
    if (event.key.startsWith('Arrow')) flushPendingNudge();
  });

  useEffect(() => {
    const releaseNudge = (event: KeyboardEvent) => onNudgeKeyUp(event);
    window.addEventListener('keyup', releaseNudge);
    return () => {
      window.removeEventListener('keyup', releaseNudge);
      if (nudgeAnnounceRef.current !== null) window.clearTimeout(nudgeAnnounceRef.current);
    };
  }, []);
  const warpEditable = selectedText !== null && !selectedText.locked
    && (selectedText.warp.kind === 'perspective' || selectedText.warp.kind === 'path' || selectedText.warp.kind === 'mesh');
  const warpEditingActive = warpEditable && warpEditingFor === selectedElementId && !isPlaying;
  const toggleWarpEditing = () => {
    if (!selectedElementId || !warpEditable) return;
    setWarpEditingFor((current) => current === selectedElementId ? null : selectedElementId);
  };
  const selectElementFromUi = (id: string | null) => {
    if (id !== selectedElementId) setWarpEditingFor(null);
    selectElement(id);
  };

  useEffect(() => {
    if (!warpEditingActive) return;
    const endWarpEditing = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setWarpEditingFor(null);
    };
    window.addEventListener('keydown', endWarpEditing, { capture: true });
    return () => window.removeEventListener('keydown', endWarpEditing, { capture: true });
  }, [warpEditingActive]);

  const inspectorSections = useMemo(() => buildInspector(document, selectedElementId), [document, selectedElementId]);
  const objectInspector = inspectorSections.find((section) => section.category === 'object');
  const effectInspector = inspectorSections.find((section) => section.category === 'effects');
  const motionInspector = inspectorSections.find((section) => section.category === 'animation');
  const canvasInspector = inspectorSections.find((section) => section.category === 'document')!;

  const changeInspectorField = (id: string, value: InspectorValue) => {
    try {
      updateDocument('Adjust property', (draft) => {
        applyInspectorValue(draft, selectedElementId, id, value);
        parseDocument(draft);
        documentAnimationDuration(draft);
      }, `inspector:${id}`);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'This property could not be changed.', 'error');
    }
  };
  const performInspectorAction = (id: string) => {
    try {
      updateDocument('Edit property', (draft) => {
        applyInspectorAction(draft, selectedElementId, id);
        parseDocument(draft);
      });
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'This property could not be changed.', 'error');
    }
  };
  const inspectorControls = { onChange: changeInspectorField, onAction: performInspectorAction };

  const changeAnimation = (id: string, action: 'toggle' | 'remove') => {
    updateDocument(action === 'toggle' ? 'Toggle animation' : 'Remove animation', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElementId);
      const index = element?.animations.findIndex((track) => track.id === id) ?? -1;
      if (!element || index < 0) return;
      if (action === 'remove') element.animations.splice(index, 1);
      else element.animations[index]!.enabled = !element.animations[index]!.enabled;
    });
  };
  const addAnimation = () => {
    if (!selectedElement) return;
    const track = createNativeAnimation(newAnimationKind);
    try {
      updateDocument('Add animation', (draft) => {
        draft.elements.find((element) => element.id === selectedElement.id)!.animations.push(track);
        documentAnimationDuration(draft);
      });
      if (!isPlaying) {
        animationTimeRef.current = 0;
        setAnimationTime(0);
      }
      setExpandedItem(track.id);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'This animation could not be added.', 'error');
    }
  };

  const removeSelected = () => {
    if (!selectedElementId) return;
    const selectedIndex = document.elements.findIndex((element) => element.id === selectedElementId);
    if (selectedIndex < 0) {
      selectElement(null);
      return;
    }
    if (document.elements[selectedIndex]?.locked) return;
    const removedName = document.elements[selectedIndex]?.name ?? 'Layer';
    updateDocument('Delete element', (draft) => {
      const index = draft.elements.findIndex((element) => element.id === selectedElementId);
      if (index >= 0) draft.elements.splice(index, 1);
    });
    const next = document.elements[selectedIndex + 1] ?? document.elements[selectedIndex - 1];
    selectElement(next?.id ?? null);
    announce(`Deleted ${removedName}`);
  };

  const duplicateSelected = () => {
    const source = document.elements.find((element) => element.id === selectedElementId);
    if (!source || source.locked) return;
    const copy = duplicateElement(source);
    updateDocument('Duplicate element', (draft) => {
      const index = draft.elements.findIndex((element) => element.id === source.id);
      draft.elements.splice(index < 0 ? draft.elements.length : index + 1, 0, copy);
    });
    selectElement(copy.id);
    announce(`Duplicated ${source.name}`);
  };

  const nudgeSelected = (dx: number, dy: number) => {
    if (!selectedElementId) return;
    const moving = document.elements.find((candidate) => candidate.id === selectedElementId);
    if (!moving || moving.locked) return;
    updateDocument('Nudge element', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElementId);
      if (element && !element.locked) {
        element.transform.x += dx;
        element.transform.y += dy;
      }
    }, `nudge:${selectedElementId}`);
    pendingNudgeRef.current = { id: moving.id, name: moving.name };
    if (nudgeAnnounceRef.current !== null) window.clearTimeout(nudgeAnnounceRef.current);
    nudgeAnnounceRef.current = window.setTimeout(() => {
      nudgeAnnounceRef.current = null;
      announcePendingNudge();
    }, 500);
  };

  const focusPresetSearch = () => {
    if (leftPanelOpen) {
      window.document.getElementById('preset-search')?.focus();
      return;
    }
    // A closed panel is `visibility: hidden` rather than unmounted, and hidden elements cannot
    // take focus. `toggleLeftPanel` only schedules the state change, so focusing in the same tick
    // is a silent no-op -- the panel opens and focus stays on the body. Defer to after the commit.
    pendingSearchFocus.current = true;
    toggleLeftPanel();
  };

  const moveSelectedLayer = (direction: -1 | 1) => {
    if (!selectedElementId) return;
    updateDocument('Reorder layer', (draft) => {
      const index = draft.elements.findIndex((element) => element.id === selectedElementId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= draft.elements.length) return;
      const [element] = draft.elements.splice(index, 1);
      draft.elements.splice(nextIndex, 0, element!);
    });
  };

  const focusCanvas = () => window.document.getElementById('design-canvas')?.focus();
  const handleUndo = () => {
    const before = documentStore.getState().past.length;
    undo();
    if (documentStore.getState().past.length < before) announce('Undid last change');
  };
  const handleRedo = () => {
    const before = documentStore.getState().future.length;
    redo();
    if (documentStore.getState().future.length < before) announce('Redid last change');
  };

  useKeyboardShortcuts({
    undo: handleUndo,
    redo: handleRedo,
    remove: removeSelected,
    duplicate: duplicateSelected,
    deselect: () => selectElement(null),
    focusSearch: focusPresetSearch,
    focusCanvas,
    nudge: nudgeSelected,
  }, isHydrated && !isImporting && !isUpdating && !projectsOpen);

  const focusTextEditor = (selectText: boolean) => {
    let attempts = 0;
    const tryFocus = () => {
      const field = window.document.getElementById('element-content');
      const visible = field instanceof HTMLTextAreaElement
        && field.getClientRects().length > 0
        && window.getComputedStyle(field).visibility !== 'hidden';
      if (field instanceof HTMLTextAreaElement && visible) {
        field.focus();
        if (selectText) field.select();
        return;
      }
      attempts += 1;
      if (attempts < 12) {
        requestAnimationFrame(tryFocus);
        return;
      }
      if (!selectText) window.document.getElementById('inspector-panel')?.focus();
    };
    requestAnimationFrame(tryFocus);
  };

  const editTextElement = (id: string) => {
    const element = document.elements.find((candidate) => candidate.id === id);
    if (element?.type !== 'text') return;
    selectElement(id);
    setInspectorTab('object');
    if (!rightPanelOpen) toggleRightPanel();
    focusTextEditor(true);
  };

  const skipToEditor = () => {
    if (inspectorTab !== 'object') setInspectorTab('object');
    if (!rightPanelOpen) toggleRightPanel();
    focusTextEditor(false);
  };

  const skipToCanvas = () => window.document.getElementById('design-canvas')?.focus();
  const skipToExport = () => window.document.getElementById('export-button')?.focus();

  /**
   * A new text layer centred on whatever canvas size the document has, stepped down and right by
   * 24 units per existing text layer and wrapped after eight steps so a long session of additions
   * keeps landing inside the picture instead of walking off a 400px canvas.
   */
  const createPlacedTextLayer = () => {
    const element = createDefaultTextElement();
    const placed = document.elements.reduce((count, candidate) =>
      count + (candidate.type === 'text' ? 1 : 0), 0);
    const offset = (placed % 8) * 24;
    element.name = 'New warp';
    element.text = 'New warp';
    element.transform.x = document.canvas.width / 2 + offset;
    element.transform.y = document.canvas.height / 2 + offset;
    return element;
  };

  const addText = () => {
    const element = createPlacedTextLayer();
    updateDocument('Add text', (draft) => {
      draft.elements.push(element);
    });
    selectElement(element.id);
  };

  const addStamp = (shape: StampId) => {
    // Cascaded rather than centred: a scene is several stamps, and dropping each one on the
    // canvas midpoint would bury it under both the word and the stamp before it. The run wraps so
    // a long session cannot walk them off the bottom-right corner.
    const placed = document.elements.reduce((count, element) => count + (element.type === 'shape' ? 1 : 0), 0);
    const offset = (placed % 8) * 56;
    const element = createStampElement(shape, [
      document.canvas.width * 0.26 + offset,
      document.canvas.height * 0.26 + offset,
    ]);
    updateDocument(`Add ${STAMP_LABELS[shape].toLocaleLowerCase()}`, (draft) => {
      draft.elements.push(element);
    });
    selectElement(element.id);
    setStampMenuOpen(false);
    stampButtonRef.current?.focus();
  };

  const updateStamp = (change: (element: ShapeElement) => void) => {
    if (!selectedShape) return;
    updateDocument('Edit stamp', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedShape.id);
      if (element?.type === 'shape') change(element);
    });
  };

  /**
   * `mergeKey` is for controls that emit a stream: a slider dragged across its track is one edit,
   * not forty. A button press is already one edit, so it passes `undefined` -- sharing a key would
   * fold two deliberate presses inside the merge window into a single history entry.
   */
  const updateSelectedTransform = (
    label: string,
    mergeKey: string | undefined,
    change: (transform: Transform) => void,
  ) => {
    if (!selectedElement) return;
    updateDocument(label, (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      if (element && !element.locked) change(element.transform);
    }, mergeKey === undefined ? undefined : `${mergeKey}:${selectedElement.id}`);
  };

  /**
   * Numeric twins for the on-canvas handles, shared by every element that has a transform.
   *
   * The handles are the fast way to do this and the reason the section exists at all, but they are
   * pointer-only and inexact. These controls are what a keyboard reaches, and what someone typing
   * an exact angle uses; both write the same five numbers, so neither can drift from the canvas.
   */
  const renderTransformSection = (element: TextElement | ShapeElement) => (
    <section className="inspector-section transform-section">
      <h2>Transform <span>{Math.round(element.transform.rotation)} DEG</span></h2>
      <p className="foundation-note">
        Drag the shape itself to move it, the square handles to resize, the round handle to rotate
        and the diamonds to slant. Hold Shift to snap angles and hold a corner's proportions.
      </p>
      <label className="range-field">
        <span>Rotation <output>{Math.round(element.transform.rotation)}</output></span>
        <input
          className="goo-range"
          type="range"
          min="-180"
          max="180"
          value={element.transform.rotation}
          onChange={(event) => {
            const rotation = Number(event.target.value);
            updateSelectedTransform('Rotate element', 'rotation', (transform) => {
              transform.rotation = rotation;
            });
          }}
        />
      </label>
      <div className="field-row">
        {(['scaleX', 'scaleY'] as const).map((axis) => (
          <label className="range-field" key={axis}>
            <span>
              {axis === 'scaleX' ? 'Scale X' : 'Scale Y'} <output>{element.transform[axis].toFixed(2)}</output>
            </span>
            <input
              className="goo-range"
              type="range"
              // Magnitude only, from the floor the canvas clamps a resize to. A handle dragged
              // past its anchor mirrors the element, and running the track through the negatives
              // to reach that would spend half of it on mirrored sizes and leave a dead zero in
              // the middle -- so the sign stays where the drag left it, and Flip below is what
              // changes it. The readout keeps showing the signed value either way.
              min="0.01"
              max="4"
              step="0.01"
              value={Math.abs(element.transform[axis])}
              onChange={(event) => {
                const magnitude = Number(event.target.value);
                updateSelectedTransform('Resize element', axis, (transform) => {
                  transform[axis] = transform[axis] < 0 ? -magnitude : magnitude;
                });
              }}
            />
          </label>
        ))}
      </div>
      <div className="field-row">
        {(['scaleX', 'scaleY'] as const).map((axis) => (
          <button
            key={axis}
            className="orb orb-xs orb-berry"
            type="button"
            aria-pressed={element.transform[axis] < 0}
            onClick={() => updateSelectedTransform('Mirror element', undefined, (transform) => {
              transform[axis] = -transform[axis];
            })}
          >
            Flip {axis === 'scaleX' ? 'X' : 'Y'}
          </button>
        ))}
      </div>
      <div className="field-row">
        {(['skewX', 'skewY'] as const).map((axis) => (
          <label className="range-field" key={axis}>
            <span>
              {axis === 'skewX' ? 'Slant X' : 'Slant Y'} <output>{Math.round(element.transform[axis])}</output>
            </span>
            <input
              className="goo-range"
              type="range"
              min="-80"
              max="80"
              value={element.transform[axis]}
              onChange={(event) => {
                const angle = Number(event.target.value);
                updateSelectedTransform('Slant element', axis, (transform) => {
                  transform[axis] = angle;
                });
              }}
            />
          </label>
        ))}
      </div>
      <button
        className="orb orb-xs orb-grape"
        type="button"
        onClick={() => updateSelectedTransform('Reset transform', undefined, (transform) => {
          // Position is deliberately left alone: this undoes the shaping, not the placement.
          transform.rotation = 0;
          transform.scaleX = 1;
          transform.scaleY = 1;
          transform.skewX = 0;
          transform.skewY = 0;
        })}
      >
        Reset shape
      </button>
    </section>
  );

  const setBackground = (paint: Paint | null) => {
    updateDocument(paint ? 'Set background' : 'Clear background', (draft) => {
      draft.canvas.background = paint;
    });
  };

  const updateText = (text: string) => {
    if (!selectedText) return;
    if (selectedText.id === starterTextId) clearStarterText();
    updateDocument(
      'Edit text',
      (draft) => {
        const element = draft.elements.find((candidate) => candidate.id === selectedText.id);
        if (element?.type !== 'text') return;
        element.text = text;
        element.name = text.trim().slice(0, 24) || 'Text';
      },
      `text:${selectedText.id}`,
    );
  };

  /**
   * Returns whether the style was applied, so callers that pick styles programmatically can tell
   * a refusal (locked layer, nothing styleable) from a successful restyle.
   */
  const applyPreset = (preset: Preset): boolean => {
    if (selectedElement?.locked) {
      pushToast('Unlock this layer before styling it', 'info');
      return false;
    }
    // With nothing selected the style still has somewhere useful to go: the topmost visible,
    // unlocked layer, or a fresh text layer in an empty document. Silently doing nothing left the
    // 125-card rack looking broken after a click on empty canvas.
    const fallback = [...document.elements].reverse().find((element) =>
      (element.type === 'text' || element.type === 'shape') && element.visible && !element.locked);
    const target = selectedElement ?? fallback ?? null;
    if (!target && document.elements.some((element) => element.type === 'text' || element.type === 'shape')) {
      pushToast('Select an unlocked layer to apply this style', 'info');
      return false;
    }
    const created = target === null ? createPlacedTextLayer() : null;
    updateDocument(`Apply ${preset.name}`, (draft) => {
      const element = target === null
        ? created
        : draft.elements.find((candidate) => candidate.id === target.id);
      if (!element || (element.type !== 'text' && element.type !== 'shape')) return;
      if (target === null) draft.elements.push(element);
      applyPresetToElement(element, preset);
    });
    if (!isPlaying) {
      animationTimeRef.current = 0;
      setAnimationTime(0);
    }
    if (viewportMode !== 'desktop' && leftPanelOpen) {
      toggleLeftPanel();
      presetButtonRef.current?.focus();
    }
    const elementId = target?.id ?? created?.id;
    if (elementId && elementId !== selectedElementId) selectElement(elementId);
    lastPresetIdRef.current = preset.id;
    return true;
  };

  const surpriseMe = () => {
    const preset = pickSurprisePreset(BUILT_IN_PRESETS, lastPresetIdRef.current);
    // applyPreset says itself why a style could not be applied.
    if (preset && applyPreset(preset)) {
      pushToast(`Surprise: ${preset.name}. Undo goes back to your last look.`, 'success');
    }
  };

  const toggleFavourite = (presetId: string) => {
    const next = toggleFavouriteId(favouriteIds, presetId);
    setFavouriteIds(next);
    writeFavouriteIds(next);
  };

  const clearPresetFilters = () => {
    setPresetQuery('');
    setPresetCategory('all');
  };

  /**
   * The effect stack editor, shared by every element that has one.
   *
   * A stamp's stack is the same list of the same effects in the same order as a word's -- the
   * renderer works from a face's alpha either way -- so it gets the same editor rather than a
   * parallel one that would drift out of step with it.
   */
  const renderEffectsSection = (effects: Effect[]) => (
    <section className="effects-section">
        <div className="section-title-row">
          <h2>Effect stack</h2>
          <span>{effects.length}</span>
        </div>
        <ol className="effect-list">
          {effects.map((effect, index) => {
            const section = effectInspector?.children?.find((item) => item.id === effect.id);
            return <InspectorStackCard key={effect.id} title={effectLabel(effect.kind)} enabled={effect.enabled}
              initiallyExpanded={expandedItem === effect.id} onToggle={() => toggleEffect(effect.id)} actions={<>
                <button type="button" disabled={index === 0} onClick={() => moveEffect(effect.id, -1)} aria-label="Move effect up" title="Move up">↑</button>
                <button type="button" disabled={index === effects.length - 1} onClick={() => moveEffect(effect.id, 1)} aria-label="Move effect down" title="Move down">↓</button>
                <button type="button" onClick={() => removeEffect(effect.id)} aria-label={`Remove ${effectLabel(effect.kind)}`} title="Remove effect">×</button>
              </>}>
              {section && <InspectorFields fields={section.fields.filter((field) => field.path.at(-1) !== 'enabled')} {...inspectorControls} />}
              <EffectPaintControls
                effect={effect}
                onKindChange={(kind) => setEffectPaintKind(effect.id, kind)}
                onSolidChange={(hex) => updateEffectColor(effect.id, 'paint', hex)}
                onStopChange={(stopIndex, hex) => updateGradientStopColor(effect.id, stopIndex, hex)}
                onStopOffsetChange={(stopIndex, offset) => updateGradientStopOffset(effect.id, stopIndex, offset)}
                onAddStop={() => addGradientStop(effect.id)}
                onRemoveStop={() => removeGradientStop(effect.id)}
                onTypeChange={(type) => updateGradientType(effect.id, type)}
                onAngleChange={(angle) => updateGradientAngle(effect.id, angle)}
              />
              {section?.children?.map((child) => <details className="metadata-section" key={child.id}>
                <summary>{child.label === 'Paint' ? 'More paint controls' : child.label}</summary>
                <InspectorSectionControls section={child} {...inspectorControls} />
              </details>)}
            </InspectorStackCard>;
          })}
        </ol>
        <div className="effect-adder">
          <select className="jelly-select" aria-label="New effect" value={newEffectKind} onChange={(event) => setNewEffectKind(event.target.value as EffectKind)}>
            {EFFECT_KINDS.map((kind) => <option key={kind} value={kind}>{effectLabel(kind)}</option>)}
          </select>
          <button className="add-effect orb orb-xs orb-lime" type="button" onClick={addEffect}>+ Add</button>
        </div>
      </section>
  );

  const visiblePresets = useMemo(
    () => filterPresetLibrary(BUILT_IN_PRESETS, presetCategory, presetQuery, new Set(favouriteIds)),
    [favouriteIds, presetCategory, presetQuery],
  );

  const toggleEffect = (effectId: string) => {
    if (!selectedElement) return;
    updateDocument('Toggle effect', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      const effect = element?.effects.find((candidate) => candidate.id === effectId);
      if (effect) effect.enabled = !effect.enabled;
    });
  };

  const addEffect = () => {
    if (!selectedElement) return;
    const effect = createEffect(newEffectKind);
    setExpandedItem(effect.id);
    updateDocument('Add effect', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      element?.effects.push(effect);
    });
  };

  const removeEffect = (effectId: string) => {
    if (!selectedElement) return;
    updateDocument('Remove effect', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      if (!element) return;
      const index = element.effects.findIndex((effect) => effect.id === effectId);
      if (index >= 0) element.effects.splice(index, 1);
    });
  };

  const moveEffect = (effectId: string, direction: -1 | 1) => {
    if (!selectedElement) return;
    updateDocument('Reorder effect', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      if (!element) return;
      const index = element.effects.findIndex((effect) => effect.id === effectId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= element.effects.length) return;
      const [effect] = element.effects.splice(index, 1);
      element.effects.splice(nextIndex, 0, effect!);
    });
  };

  const updateEffectColor = (effectId: string, target: 'paint' | 'color' | 'highlight' | 'shadow', hex: string) => {
    if (!selectedElement) return;
    const rgb = hexToRgb(hex);
    if (!rgb) return;
    updateDocument('Change effect color', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      const effect = element?.effects.find((candidate) => candidate.id === effectId);
      if (!effect) return;
      if (target === 'paint' && 'paint' in effect && effect.paint.kind === 'solid') {
        effect.paint.color = [rgb[0], rgb[1], rgb[2], effect.paint.color[3]];
      } else if (target === 'color' && 'color' in effect) {
        effect.color = [rgb[0], rgb[1], rgb[2], effect.color[3]];
      } else if (effect.kind === 'bevel' && (target === 'highlight' || target === 'shadow')) {
        const slot = target === 'highlight' ? effect.highlight : effect.shadow;
        slot.color = [rgb[0], rgb[1], rgb[2], slot.color[3]];
      }
    }, `effect-color:${effectId}:${target}`);
  };

  const setEffectPaintKind = (effectId: string, kind: 'solid' | 'gradient') => {
    if (!selectedElement) return;
    updateDocument(kind === 'gradient' ? 'Make paint a gradient' : 'Make paint solid', (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      const effect = element?.effects.find((candidate) => candidate.id === effectId);
      if (!effect || !('paint' in effect) || effect.paint.kind === kind) return;
      effect.paint = kind === 'gradient' ? toGradientPaint(effect.paint) : toSolidPaint(effect.paint);
    });
  };

  const updateEffectGradient = (
    effectId: string,
    label: string,
    change: (gradient: Gradient) => Gradient | void,
    mergeKey?: string,
  ) => {
    if (!selectedElement) return;
    updateDocument(label, (draft) => {
      const element = draft.elements.find((candidate) => candidate.id === selectedElement.id);
      const effect = element?.effects.find((candidate) => candidate.id === effectId);
      if (!effect || !('paint' in effect) || effect.paint.kind !== 'gradient') return;
      effect.paint.gradient = change(effect.paint.gradient) ?? effect.paint.gradient;
    }, mergeKey);
  };

  const updateGradientStopColor = (effectId: string, stopIndex: number, hex: string) => {
    const rgb = hexToRgb(hex);
    if (!rgb) return;
    updateEffectGradient(effectId, 'Change gradient stop', (gradient) => {
      const stop = gradient.stops[stopIndex];
      if (stop) stop.color = [rgb[0], rgb[1], rgb[2], stop.color[3]];
    }, `gradient-stop:${effectId}:${stopIndex}`);
  };

  const updateGradientStopOffset = (effectId: string, stopIndex: number, offset: number) => {
    updateEffectGradient(effectId, 'Move gradient stop', (gradient) => {
      const stop = gradient.stops[stopIndex];
      if (!stop) return;
      // Neighbours bound the move, inclusively: stops may meet -- two stops sharing an offset are
      // the model's hard edge -- but never pass each other, since the schema requires order.
      const low = gradient.stops[stopIndex - 1]?.offset ?? 0;
      const high = gradient.stops[stopIndex + 1]?.offset ?? 1;
      stop.offset = Math.min(high, Math.max(low, offset));
    }, `gradient-offset:${effectId}:${stopIndex}`);
  };

  const updateGradientAngle = (effectId: string, angle: number) => {
    updateEffectGradient(effectId, 'Turn gradient', (gradient) => { gradient.angle = angle; },
      `gradient-angle:${effectId}`);
  };

  const updateGradientType = (effectId: string, type: Gradient['type']) => {
    updateEffectGradient(effectId, 'Change gradient shape', (gradient) => { gradient.type = type; });
  };

  const addGradientStop = (effectId: string) => {
    updateEffectGradient(effectId, 'Add gradient stop', withAddedStop);
  };

  const removeGradientStop = (effectId: string) => {
    updateEffectGradient(effectId, 'Remove gradient stop', withRemovedStop);
  };

  const handleExport = async () => {
    if (isExporting) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setActiveExport({ format: exportFormat, scale: exportScale });
    setExportProgress(0);
    setExportPhase(exportFormat === 'png' ? null : 'rendering');
    try {
      if (exportFormat === 'png') {
        const result = await exportPng(document, exportScale);
        downloadPng(result);
        pushToast(
          `Exported ${result.width} x ${result.height} ${document.canvas.background ? 'PNG with background' : 'transparent PNG'}`,
          'success',
        );
      } else {
        const result = await exportAnimation(document, {
          format: exportFormat,
          scale: exportScale,
          onProgress: setExportProgress,
          onPhase: setExportPhase,
          signal: controller.signal,
        });
        downloadAnimation(result);
        // A frame rate the budget lowered is still a successful export, but it is not the export
        // that was asked for, so it says so rather than reporting plain success. `reduced` rather
        // than a rate comparison: rounding a whole number of frames back into a rate can land
        // under the requested one without anything having been given up.
        if (result.reduced) {
          pushToast(
            `Exported ${result.frameCount}-frame ${exportFormat.toUpperCase()} at ${result.fps} fps,`
            + ` down from ${result.requestedFps} fps to fit this resolution in memory`,
            'warning',
          );
        } else {
          pushToast(`Exported ${result.frameCount}-frame ${exportFormat.toUpperCase()}`, 'success');
        }
      }
    } catch (error) {
      if (!isExportCancelled(error)) pushToast(exportErrorMessage(error), 'error');
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null;
      setActiveExport(null);
      setExportProgress(0);
      setExportPhase(null);
    }
  };

  const cancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const handleScrub = (time: number) => {
    if (isPlaying) setPlayRequested(false);
    animationTimeRef.current = time;
    setAnimationTime(time);
  };

  const handleExportFrame = async () => {
    if (isExporting || !hasAnimations) return;
    setActiveExport({ format: 'png', scale: exportScale });
    setExportProgress(0);
    try {
      const frameDocument = evaluateDocumentAtTime(document, animationTime);
      const seconds = animationTime * animationDuration;
      const result = await exportPng(frameDocument, exportScale);
      downloadPng({
        ...result,
        filename: result.filename.replace(/\.png$/i, `-${seconds.toFixed(1)}s.png`),
      });
      pushToast(`Exported frame at ${seconds.toFixed(1)} s`, 'success');
    } catch (error) {
      pushToast(exportErrorMessage(error), 'error');
    } finally {
      setActiveExport(null);
      setExportProgress(0);
    }
  };

  const handleShare = async () => {
    try {
      const url = buildShareUrl(document, window.location);
      if (navigator.share) await navigator.share({ title: document.name, url });
      else await navigator.clipboard.writeText(url);
      pushToast('Share link ready', 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Could not share this document', 'error');
    }
  };

  const applyServiceWorkerUpdate = async () => {
    if (!serviceWorkerUpdate || isUpdating) return;
    setIsUpdating(true);
    try {
      await autosaveRef.current?.flush();
      await serviceWorkerUpdate();
    } catch (error) {
      setIsUpdating(false);
      pushToast(error instanceof Error ? error.message : 'Could not apply the update', 'error');
    }
  };

  // The canvas shows the scrubbed frame, including while paused so someone can edit any moment of
  // the loop. Gestures solve in this preview space, so the transform handler maps their result
  // back onto the document's own values instead of baking an animation's offset or scale into it.
  const previewDocument = evaluateDocumentAtTime(document, hasAnimations ? animationTime : 0);
  const completeViewportChange = (nextZoom: number, nextPan: ViewportPan) => {
    applyBoundedViewport(viewportRef.current, wrapRef.current, nextZoom, nextPan);
  };

  const zoomAroundCentre = (nextZoom: number) => {
    const state = useEditorStore.getState();
    const zoomValue = clampZoom(nextZoom);
    completeViewportChange(
      zoomValue,
      zoomAroundPoint(state.pan, state.zoom, zoomValue, 0, 0),
    );
  };

  const fitZoomToViewport = () => {
    const viewport = viewportRef.current ?? window.document.querySelector('.canvas-viewport');
    const wrap = wrapRef.current ?? window.document.querySelector<HTMLElement>('.artboard-wrap');
    if (!(viewport instanceof HTMLElement) || !wrap) return;
    // `offsetWidth` is a layout measurement and ignores the `transform: scale(zoom)` on the wrap,
    // so it is the unzoomed size directly. Measuring the transformed rect and dividing by `zoom`
    // instead would make this depend on the zoom being applied already -- and the wrap animates
    // over 120ms, so a rect read mid-transition belongs to a zoom the element has not reached.
    if (wrap.offsetWidth === 0 || wrap.offsetHeight === 0) return;
    // `clientWidth` includes the viewport's own padding, which is not usable space.
    const styles = window.getComputedStyle(viewport);
    const availableWidth = viewport.clientWidth
      - Number.parseFloat(styles.paddingLeft) - Number.parseFloat(styles.paddingRight);
    const availableHeight = viewport.clientHeight
      - Number.parseFloat(styles.paddingTop) - Number.parseFloat(styles.paddingBottom);
    // The result is the absolute zoom that fits, not a factor to apply to the current one.
    const scale = Math.min(availableWidth / wrap.offsetWidth, availableHeight / wrap.offsetHeight);
    if (!Number.isFinite(scale) || scale <= 0) return;
    setZoomPan(clampZoom(scale), { x: 0, y: 0 });
  };

  const startFreshDocument = async () => {
    if (isStartingFresh) return;
    setIsStartingFresh(true);
    const freshDocument = createDefaultDocument();
    try {
      // Persist the fresh document before leaving recovery, or a reload without an edit returns
      // to the damaged active record and traps the editor on this screen.
      await saveDocument(freshDocument);
    } catch (error) {
      setRestoreError(error instanceof Error ? error.message : 'Could not save a new document');
      setIsStartingFresh(false);
      return;
    }
    startWithDefaultDocument(freshDocument);
    clearShareFragment();
    autosaveRef.current?.stop();
    autosaveRef.current = startEditorAutosave();
    setIsStartingFresh(false);
    setIsHydrated(true);
    setRestoreError(null);
  };

  const activateDocument = (next: WordWarpDocument, isStarter = false) => {
    autosaveRef.current?.stop();
    if (isStarter) {
      startWithDefaultDocument(next);
    } else {
      replaceDocument(next);
      selectElement(next.elements[0]?.id ?? null);
      clearStarterText();
    }
    clearShareFragment();
    autosaveRef.current = startEditorAutosave();
  };

  const flushCurrentDocument = async () => {
    await autosaveRef.current?.flush();
  };

  const renameProject = async (name: string) => {
    const current = documentStore.getState().document;
    if (name === current.name) return;
    updateDocument('Rename project', (draft) => { draft.name = name; }, `project-name:${current.id}`);
    await flushCurrentDocument();
  };

  const startNewProject = async () => {
    await flushCurrentDocument();
    const fresh = createDefaultDocument();
    await addProject(fresh);
    activateDocument(fresh, true);
  };

  const openProject = async (id: string) => {
    await flushCurrentDocument();
    const loaded = await loadSavedProject(id);
    await setActiveProject(id);
    activateDocument(loaded);
  };

  const duplicateProject = async (id: string) => {
    await flushCurrentDocument();
    const current = documentStore.getState().document;
    const source = id === current.id ? structuredClone(current) : await loadSavedProject(id);
    const now = new Date().toISOString();
    const copy: WordWarpDocument = {
      ...source,
      id: createId(),
      name: `${source.name} copy`,
      meta: { ...source.meta, created: now, modified: now },
    };
    await addProject(copy);
    activateDocument(copy);
  };

  const deleteProject = async (id: string) => {
    // Never waits for the open project to save: with full storage that save fails, and deleting a
    // project is how somebody makes room for it.
    if (id !== documentStore.getState().document.id) {
      await deleteSavedProject(id);
      return;
    }
    const closing = autosaveRef.current;
    await closing?.flush().catch(() => undefined);
    const fresh = createDefaultDocument();
    await saveDocument(fresh);
    activateDocument(fresh, true);
    // Stopping the old autosave tries a failed save once more. Without waiting for that attempt, it
    // could bring the deleted project back.
    await closing?.flush().catch(() => undefined);
    await deleteSavedProject(id);
    await setActiveProject(fresh.id);
  };

  const openProjectFile = async (file: File) => {
    const loaded = await readProjectFile(file);
    await flushCurrentDocument();
    await addProject(loaded);
    activateDocument(loaded);
  };

  const saveProjectFile = () => downloadProjectFile(documentStore.getState().document);

  if (restoreError) {
    return (
      <div className="loading-screen recovery-screen" role="alert">
        <strong>Could not restore your saved document</strong>
        <p>{restoreError}</p>
        <div>
          <button className="orb orb-sm orb-aqua" type="button" onClick={() => window.location.reload()}>Retry</button>
          <button className="orb orb-sm orb-lime" type="button" disabled={isStartingFresh} onClick={() => void startFreshDocument()}>
            {isStartingFresh ? 'Starting...' : 'Start a new document'}
          </button>
        </div>
      </div>
    );
  }

  if (!isHydrated) {
    return <div className="loading-screen" role="status">Warming up the goo…</div>;
  }

  return (
    <div
      className="app-shell"
      inert={isImporting || isUpdating}
      aria-busy={isImporting || isUpdating}
      style={{
        '--rack-user-width': `${rackWidth}px`,
        '--preset-size': `${PRESET_SIZES[presetSizeStep] ?? PRESET_SIZES[2]}px`,
      } as CSSProperties}
    >
      <nav className="skip-links" aria-label="Skip links">
        <a href="#element-content" onClick={(event) => { event.preventDefault(); skipToEditor(); }}>Skip to text editor</a>
        <a href="#design-canvas" onClick={(event) => { event.preventDefault(); skipToCanvas(); }}>Skip to canvas</a>
        <a href="#export-button" onClick={(event) => { event.preventDefault(); skipToExport(); }}>Skip to export</a>
      </nav>
      <header className="topbar">
        <h1 className="sr-only">WordWarp editor</h1>
        <button
          className="brand"
          type="button"
          aria-label="WordWarp Your Gooey Type Lab"
          onClick={() => pushToast('WordWarp goo is fresh and wobbly')}
        >
          {/* The official lockup, byte-identical to media-sources/logo.png. The words live in the
              button's label; at header size the baked-in claim is decorative. */}
          <img className="brand-logo" src={brandLogo} alt="" />
        </button>

        <div className="history-actions" role="group" aria-label="History controls">
          <button className="orb orb-sm orb-grape" type="button" onClick={handleUndo} disabled={pastCount === 0} title="Undo (Ctrl+Z)">
            Undo
          </button>
          <button className="orb orb-sm orb-lime" type="button" onClick={handleRedo} disabled={futureCount === 0} title="Redo (Ctrl+Shift+Z)">
            Redo
          </button>
        </div>

        {/* The document's own actions share the first narrow row beside the history buttons.
            Projects and file actions belong in this group too, not in the export cluster. */}
        <div className="document-actions">
          <button
            className="orb orb-sm orb-grape projects-button"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={projectsOpen}
            onClick={() => setProjectsOpen(true)}
          >Projects</button>
          <button className="share-button orb orb-sm orb-aqua" type="button" onClick={() => void handleShare()}>Share</button>
        </div>

        <div className="topbar-actions">
          <button
            ref={presetButtonRef}
            className="panel-toggle panel-toggle-presets orb orb-sm orb-berry"
            type="button"
            onClick={toggleLeftPanel}
            aria-expanded={leftPanelOpen}
            aria-controls="preset-panel"
          >Presets</button>
          <button
            className="panel-toggle panel-toggle-inspector orb orb-sm orb-tangerine"
            type="button"
            onClick={toggleRightPanel}
            aria-expanded={rightPanelOpen}
            aria-controls="inspector-panel"
          >Inspect</button>
          <select
            className="export-format jelly-select"
            aria-label="Export format"
            value={exportFormat}
            onChange={(event) => setExportFormat(event.target.value as ExportFormat)}
          >
            <option value="png">PNG</option>
            <option value="apng">APNG</option>
            <option value="gif">GIF</option>
          </select>
          <select
            className="export-format export-scale jelly-select"
            aria-label="Export resolution"
            value={exportScale}
            onChange={(event) => setExportScale(Number(event.target.value))}
          >
            <option value={1}>1x</option>
            <option value={2}>2x</option>
            <option value={3}>3x</option>
            <option value={4}>4x</option>
          </select>
          <button
            className="export-button orb orb-lg orb-sun"
            id="export-button"
            type="button"
            aria-label={isExporting ? undefined : `Export ${exportFormat.toUpperCase()}`}
            onClick={() => void handleExport()}
            disabled={isExporting}
          >
            {isExporting
              ? activeExport.format === 'png'
                ? 'Exporting…'
                : exportPhase === 'encoding'
                  ? 'Encoding…'
                  : `${Math.round(exportProgress * 100)}%`
              : <>Export <span className="export-format-name">{exportFormat.toUpperCase()}</span></>} <span className="export-star" aria-hidden="true">✦</span>
          </button>
          <ExportCopyButton document={document} scale={exportScale} disabled={isExporting} onToast={pushToast} />
          <a className="licenses-link" href={`${import.meta.env.BASE_URL}licenses/index.html`} target="_blank" rel="noopener">Licenses</a>
        </div>
      </header>

      <div className={`workspace ${leftPanelOpen ? '' : 'left-closed'} ${rightPanelOpen ? '' : 'right-closed'}`}>
        <aside id="preset-panel" className="preset-panel" aria-label="Preset library">
          <div className="panel-heading">
            <span>STYLE RACK</span>
            <span className="panel-heading-tools">
              <button
                className="orb orb-xs orb-sun surprise-button"
                type="button"
                onClick={surpriseMe}
                title="Apply a random finished style. Undo brings the last look back."
              >
                <span aria-hidden="true">✦</span> Surprise me
              </button>
              <span className="count">{String(visiblePresets.length).padStart(2, '0')}</span>
            </span>
          </div>
          <label className="search-field jelly-field-wrap">
            <span className="sr-only">Search presets</span>
            <input
              id="preset-search"
              type="search"
              placeholder="Find a look..."
              value={presetQuery}
              onChange={(event) => setPresetQuery(event.target.value)}
            />
            <kbd>/</kbd>
          </label>
          <div className="preset-categories" role="group" aria-label="Preset categories">
            {presetCategories.map((category, index) => (
              <button
                key={category.id}
                type="button"
                className={`bean bean-${index % BEAN_COLOR_COUNT} ${presetCategory === category.id ? 'active' : ''}`}
                aria-pressed={presetCategory === category.id}
                onClick={() => setPresetCategory(category.id)}
              >
                {category.label}
              </button>
            ))}
          </div>
          <div className="preset-size-row">
            <span>Preview size</span>
            <span className="preset-size-controls" role="group" aria-label="Preview size">
              <button
                className="orb orb-xs orb-aqua"
                type="button"
                aria-label="Smaller previews"
                disabled={presetSizeStep === 0}
                onClick={() => stepPresetSize(-1)}
              >−</button>
              <output className="jelly-pill">{PRESET_SIZE_LABELS[presetSizeStep]}</output>
              <button
                className="orb orb-xs orb-aqua"
                type="button"
                aria-label="Larger previews"
                disabled={presetSizeStep === PRESET_SIZES.length - 1}
                onClick={() => stepPresetSize(1)}
              >+</button>
            </span>
          </div>
          <div className="preset-grid">
            {visiblePresets.map((preset) => {
              const favourite = favouriteIds.includes(preset.id);
              return (
                <div className="preset-tile" key={preset.id}>
                  <button
                    className="preset-card"
                    type="button"
                    onClick={() => applyPreset(preset)}
                  >
                    <PresetPreview preset={preset} swatch={swatchGradient(preset.preview)} previewText={previewText} />
                    <span className="preset-meta">
                      <strong id={`preset-name-${preset.id}`}>{preset.name}</strong>
                      <small>{preset.category.toUpperCase()}{preset.animated ? ' / MOTION' : ''}</small>
                    </span>
                  </button>
                  <button
                    className="preset-favourite"
                    type="button"
                    aria-pressed={favourite}
                    aria-label={`Favourite: ${preset.name}`}
                    title={favourite
                      ? `Remove ${preset.name} from favourites`
                      : `Add ${preset.name} to favourites`}
                    onClick={() => toggleFavourite(preset.id)}
                  >
                    <span className="favourite-heart" aria-hidden="true">{favourite ? '♥' : '♡'}</span>
                  </button>
                </div>
              );
            })}
          </div>
          {visiblePresets.length === 0 && (
            <div className="foundation-note preset-empty">
              {presetCategory === 'favourites' && !presetQuery.trim() ? (
                <p>No favourites yet. Tap the heart on a style to keep it here.</p>
              ) : <p>No styles match these filters.</p>}
              <button className="orb orb-xs orb-aqua" type="button" onClick={clearPresetFilters}>
                {presetCategory === 'favourites' && !presetQuery.trim() ? 'Show all styles' : 'Clear filters'}
              </button>
            </div>
          )}
        </aside>

        {/* Only the three-column desktop layout has a rack edge to drag: below 1051px the rack is
            an overlay sitting on top of the canvas, and its width is not the canvas's loss. */}
        {viewportMode === 'desktop' && leftPanelOpen && (
          <RackResizer width={rackWidth} onResize={setRackWidth} onReset={resetRackWidth} />
        )}

        <main className="canvas-panel">
          <div className="canvas-toolbar">
            <div className="tool-group" role="group" aria-label="Canvas tools">
              <button className="orb orb-xs orb-lime" type="button" onClick={addText}>Add Text</button>
              <button
                ref={stampButtonRef}
                className="orb orb-xs orb-aqua"
                type="button"
                aria-expanded={stampMenuOpen}
                aria-controls="stamp-menu"
                onClick={() => setStampMenuOpen((open) => !open)}
              >
                Add Stamp
              </button>
            </div>
            {stampMenuOpen && (
              <div className="stamp-menu" id="stamp-menu" role="group" aria-label="Place a stamp">
                {STAMP_GROUPS.map((group) => (
                  <section className="stamp-group" key={group.id} aria-label={group.label}>
                    <h3>{group.label}</h3>
                    <div className="stamp-grid">
                      {STAMP_IDS_BY_GROUP[group.id].map((shape) => (
                        <button key={shape} className="stamp-choice" type="button" onClick={() => addStamp(shape)}>
                          <svg viewBox="0 0 40 40" aria-hidden="true"><path d={stampPreviewPaths[shape]} /></svg>
                          <span>{STAMP_LABELS[shape]}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
            <span className="canvas-status" title={canvasStatusLabel(document.canvas)}>
              {canvasStatusLabel(document.canvas)}
            </span>
          </div>

          <div
            className="canvas-viewport"
            ref={viewportRef}
            style={{ '--artboard-aspect': String(document.canvas.width / document.canvas.height) } as CSSProperties}
          >
            <div
              className="artboard-wrap"
              ref={wrapRef}
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            >
              <DocumentCanvas
                document={previewDocument}
                selectedElementId={selectedElementId}
                zoom={zoom}
                pan={pan}
                onViewportChange={completeViewportChange}
                onTransformCancel={cancelTransaction}
                warpEditing={warpEditingActive}
                canEditWarp={warpEditable && !isPlaying}
                inspectorOpen={rightPanelOpen}
                onToggleWarpEditing={toggleWarpEditing}
                onSelect={selectElementFromUi}
                onAddText={addText}
                onTransformStart={isPlaying ? undefined : (id, gesture) => {
                  const baseElement = document.elements.find((candidate) => candidate.id === id);
                  const evaluatedElement = previewDocument.elements.find((candidate) => candidate.id === id);
                  gestureStartRef.current = baseElement && evaluatedElement
                    ? {
                      elementId: id,
                      base: structuredClone(baseElement.transform),
                      evaluated: structuredClone(evaluatedElement.transform),
                    }
                    : null;
                  beginTransaction(GESTURE_LABELS[gesture], `${gesture}:${id}`);
                }}
                onTransform={isPlaying ? undefined : (id, transform) => {
                  const start = gestureStartRef.current;
                  const mapped = start && start.elementId === id
                    ? applyGestureToBaseTransform(start.base, start.evaluated, transform)
                    : transform;
                  updateDocument('Transform element', (draft) => {
                    const element = draft.elements.find((candidate) => candidate.id === id);
                    if (element && !element.locked) element.transform = mapped;
                  });
                }}
                onTransformEnd={isPlaying ? undefined : () => {
                  gestureStartRef.current = null;
                  commitTransaction();
                }}
                onEditText={editTextElement}
                onWarpStart={isPlaying ? undefined : (id, label) => {
                  beginTransaction(label, `warp:${id}`);
                }}
                onWarp={isPlaying ? undefined : (id, handle, target) => {
                  updateDocument('Edit warp', (draft) => {
                    const element = draft.elements.find((candidate) => candidate.id === id);
                    if (element?.type === 'text' && !element.locked) {
                      element.warp = moveWarpHandle(element.warp, handle, target);
                    }
                  });
                }}
                onWarpEnd={isPlaying ? undefined : commitTransaction}
              />
            </div>
          </div>

          <div className="canvas-footer">
            {hasAnimations && (
              <MotionTimeline
                duration={animationDuration}
                time={animationTime}
                onScrub={handleScrub}
                onExportFrame={() => void handleExportFrame()}
                exporting={isExporting}
              />
            )}
            <div className="zoom-strip">
              <button className="orb orb-xs orb-aqua" type="button" onClick={fitZoomToViewport}>Fit</button>
              <button className="orb orb-xs orb-grape" type="button" onClick={() => setZoomPan(1, { x: 0, y: 0 })} title="Reset zoom">Reset</button>
              <button className="orb orb-xs orb-berry" type="button" onClick={() => zoomAroundCentre(zoom - 0.1)} aria-label="Zoom out">−</button>
              <output className="jelly-pill" aria-label={`Zoom ${Math.round(zoom * 100)}%`}>{Math.round(zoom * 100)}%</output>
              <button className="orb orb-xs orb-berry" type="button" onClick={() => zoomAroundCentre(zoom + 0.1)} aria-label="Zoom in">+</button>
              <button
                type="button"
                className={`orb orb-xs orb-lime ${isPlaying ? 'playing' : ''}`}
                disabled={!hasAnimations}
                title={hasAnimations ? undefined : 'Add an animated preset to preview motion'}
                onClick={() => {
                  // Pausing rewinds to frame zero, the document's own pose, and resuming starts
                  // from the frame on screen. Scrubbed frames stay editable; the transform handler
                  // maps each gesture back onto the document's own values.
                  if (isPlaying) {
                    animationTimeRef.current = 0;
                    setAnimationTime(0);
                  }
                  setPlayRequested(!isPlaying);
                }}
                aria-pressed={isPlaying}
              >
                {isPlaying ? 'Pause' : 'Play'}
              </button>
            </div>
          </div>
        </main>

        <aside id="inspector-panel" className="inspector-panel" aria-label="Inspector" tabIndex={-1}>
          <div className="panel-heading">
            <span>GOO CONTROLS</span>
            <span className="selection-dot" aria-hidden="true" />
          </div>
          <div className="inspector-tabs" role="tablist" aria-label="Editor sections">
            {(['object', 'effects', 'motion', 'canvas'] as const).map((tab, index, tabs) => (
              <button key={tab} id={`inspector-tab-${tab}`} type="button" role="tab"
                aria-selected={inspectorTab === tab} aria-controls={`inspector-${tab}`} tabIndex={inspectorTab === tab ? 0 : -1}
                onClick={() => setInspectorTab(tab)} onKeyDown={(event) => {
                  const next = event.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length]
                    : event.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length]
                      : event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : undefined;
                  if (!next) return;
                  event.preventDefault(); setInspectorTab(next);
                  event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#inspector-tab-${next}`)?.focus();
                }}>{tab.charAt(0).toUpperCase() + tab.slice(1)}</button>
            ))}
          </div>
          <div id="inspector-object" role="tabpanel" aria-labelledby="inspector-tab-object" hidden={inspectorTab !== 'object'}>
          {selectedText ? (
            <>
              <section className="inspector-section open">
                <h2>Text</h2>
                <label>
                  <span>Content</span>
                  <textarea
                    id="element-content"
                    className="jelly-field"
                    value={selectedText.text}
                    onPointerDown={(event) => {
                      starterPointerFocusRef.current = event.currentTarget !== event.currentTarget.ownerDocument.activeElement
                        && selectedText.id === starterTextId
                        && selectedText.text === 'WordWarp';
                    }}
                    onFocus={(event) => {
                      if (selectedText.id !== starterTextId || selectedText.text !== 'WordWarp') return;
                      event.currentTarget.select();
                    }}
                    onPointerUp={(event) => {
                      if (!starterPointerFocusRef.current) return;
                      starterPointerFocusRef.current = false;
                      if (selectedText.id !== starterTextId || selectedText.text !== 'WordWarp') return;
                      const target = event.currentTarget;
                      requestAnimationFrame(() => {
                        if (target.ownerDocument.activeElement === target && target.value === 'WordWarp') target.select();
                      });
                    }}
                    onChange={(event) => updateText(event.target.value)}
                    rows={3}
                  />
                </label>
                <div className="font-family-field">
                  <FontPicker
                    value={selectedText.font.family}
                    onPick={(entry: FontCatalogEntry) => {
                      updateDocument('Change font family', (draft) => {
                        const element = draft.elements.find((item) => item.id === selectedText.id);
                        if (element?.type !== 'text') return;
                        element.font.family = entry.family;
                        element.font.source = entry.source;
                        element.font.weight = entry.weight;
                        // The catalogue's bundled display faces ship upright-only, and global
                        // font-synthesis is off, so an inherited italic flag would render
                        // nothing. Resetting it keeps the pick honest.
                        element.font.italic = false;
                      }, `font:${selectedText.id}`);
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>
                    <span>Size</span>
                    <InspectorNumberInput
                      key={selectedText.id}
                      className="jelly-field"
                      min={8}
                      max={600}
                      step={1}
                      value={selectedText.layout.size}
                      onChange={(size) => {
                        updateDocument('Change text size', (draft) => {
                          const element = draft.elements.find((item) => item.id === selectedText.id);
                          if (element?.type === 'text') element.layout.size = size;
                        }, `size:${selectedText.id}`);
                      }}
                    />
                  </label>
                  <label>
                    <span>Weight</span>
                    <select
                      className="jelly-select"
                      value={selectedText.font.weight}
                      onChange={(event) => {
                        const weight = Number(event.target.value);
                        updateDocument('Change font weight', (draft) => {
                          const element = draft.elements.find((item) => item.id === selectedText.id);
                          if (element?.type === 'text') element.font.weight = weight;
                        });
                      }}
                    >
                      <option value="400">Regular</option>
                      <option value="600">Semibold</option>
                      <option value="700">Bold</option>
                      <option value="900">Black</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="inspector-section warp-section">
                <h2>Warp <span>{selectedText.warp.kind.toUpperCase()}</span></h2>
                {warpEditable && !isPlaying && (
                  <button
                    type="button"
                    className={`orb orb-xs warp-edit-toggle ${warpEditingActive ? 'orb-sun active' : 'orb-aqua'}`}
                    aria-pressed={warpEditingActive}
                    onClick={toggleWarpEditing}
                  >
                    Edit warp
                  </button>
                )}
                {(selectedText.warp.kind === 'perspective' || selectedText.warp.kind === 'path' || selectedText.warp.kind === 'mesh') && (
                  <p className="foundation-note">
                    Drag the yellow handles on the canvas, or type exact positions below.
                  </p>
                )}
                <InspectorSectionControls section={objectInspector!.children!.find((section) => section.label === 'Warp')!} {...inspectorControls} />
              </section>

              {renderTransformSection(selectedText)}


            </>
          ) : selectedShape ? (
            <>
              <section className="inspector-section open">
                <h2>Stamp</h2>
                <label>
                  <span>Shape</span>
                  <select
                    className="jelly-select"
                    value={selectedShape.shape}
                    onChange={(event) => {
                      const shape = event.target.value as StampId;
                      updateStamp((element) => {
                        element.shape = shape;
                        // Switching stamp regenerates geometry, so any detached path has to go with
                        // it -- keeping it would silently ignore the choice the user just made.
                        element.path = null;
                        if (element.name === STAMP_LABELS[selectedShape.shape]) element.name = STAMP_LABELS[shape];
                      });
                    }}
                  >
                    {STAMP_GROUPS.map((group) => (
                      <optgroup key={group.id} label={group.label}>
                        {STAMP_IDS_BY_GROUP[group.id].map((shape) => (
                          <option key={shape} value={shape}>{STAMP_LABELS[shape]}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {selectedShape.path && (
                  <p className="foundation-note">
                    This stamp has edited geometry, so the shape above is a record of where it came
                    from rather than what gets drawn.
                  </p>
                )}
                <label className="range-field">
                  <span>Width <output>{Math.round(selectedShape.width)}</output></span>
                  <input
                    className="goo-range"
                    type="range"
                    min="16"
                    max="900"
                    value={selectedShape.width}
                    onChange={(event) => {
                      const width = Number(event.target.value);
                      updateStamp((element) => { element.width = width; });
                    }}
                  />
                </label>
                <label className="range-field">
                  <span>Height <output>{Math.round(selectedShape.height)}</output></span>
                  <input
                    className="goo-range"
                    type="range"
                    min="16"
                    max="900"
                    value={selectedShape.height}
                    onChange={(event) => {
                      const height = Number(event.target.value);
                      updateStamp((element) => { element.height = height; });
                    }}
                  />
                </label>
                <p className="foundation-note">
                  Stamps take the whole effect stack and every style in the rack, so a decoration
                  can be chromed, bevelled or sprayed exactly like a word.
                </p>
              </section>
              {renderTransformSection(selectedShape)}
            </>
          ) : (
            <div className="no-selection">
              <span>Nothing selected</span>
              <p>Select a layer on the canvas or in the layers strip, or start something new.</p>
              <div className="no-selection-actions">
                <button className="orb orb-xs orb-lime" type="button" onClick={addText}>Add Text</button>
                <button className="orb orb-xs orb-aqua" type="button" onClick={() => focusPresetSearch()}>Browse styles</button>
              </div>
            </div>
          )}

          {objectInspector && <section className="inspector-section object-details">
            <h2>Layer properties</h2>
            <InspectorFields fields={objectInspector.fields} {...inspectorControls} />
            {objectInspector.children?.filter((section) => section.label !== 'Warp').map((section) => {
              const filtered = { ...section, fields: section.fields.filter((field) => !['Content', 'Font family', 'Weight', 'Font size', 'Stamp'].includes(field.label)) };
              if (!filtered.fields.length && !filtered.children?.length) return null;
              return <details className="metadata-section" key={section.id}>
                <summary>{section.label === 'Text & font' ? 'Typography' : section.label === 'Position & transform' ? 'Exact position & transform' : section.label}</summary>
                <InspectorSectionControls section={filtered} {...inspectorControls} />
              </details>;
            })}
          </section>}
          </div>
          <div id="inspector-effects" role="tabpanel" aria-labelledby="inspector-tab-effects" hidden={inspectorTab !== 'effects'}>
            {selectedText || selectedShape ? renderEffectsSection(selectedElement!.effects) : <p className="inspector-empty">Select a layer to edit its effects.</p>}
          </div>
          <div id="inspector-motion" role="tabpanel" aria-labelledby="inspector-tab-motion" hidden={inspectorTab !== 'motion'}>
            {selectedText || selectedShape ? <section className="effects-section">
              <div className="section-title-row"><h2>Animation tracks</h2><span>{selectedElement!.animations.length}</span></div>
              <p className="inspector-hint">Combine tracks, then use Play below the canvas to preview the loop.</p>
              <ol className="effect-list motion-list">
                {selectedElement!.animations.map((track) => {
                  const section = motionInspector?.children?.find((item) => item.id === track.id);
                  return <InspectorStackCard key={track.id} title={section?.label ?? track.kind} enabled={track.enabled}
                    initiallyExpanded={expandedItem === track.id} onToggle={() => changeAnimation(track.id, 'toggle')}
                    actions={<button type="button" onClick={() => changeAnimation(track.id, 'remove')} aria-label={`Remove ${section?.label ?? track.kind}`} title="Remove animation">×</button>}>
                    {section && <InspectorFields fields={section.fields.filter((field) => field.path.at(-1) !== 'enabled')} {...inspectorControls} />}
                  </InspectorStackCard>;
                })}
              </ol>
              {!selectedElement!.animations.length && <p className="inspector-empty">Add motion to this layer.</p>}
              <div className="effect-adder">
                <select className="jelly-select" aria-label="New animation" value={newAnimationKind}
                  onChange={(event) => setNewAnimationKind(event.target.value as AnimationTrack['kind'])}>
                  {nativeAnimationKinds.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
                </select>
                <button className="add-effect orb orb-xs orb-lime" type="button" onClick={addAnimation}>+ Add</button>
              </div>
            </section> : <p className="inspector-empty">Select a layer to edit its motion.</p>}
          </div>
          <div id="inspector-canvas" role="tabpanel" aria-labelledby="inspector-tab-canvas" hidden={inspectorTab !== 'canvas'}>
          <section className="inspector-section">
            <h2>Document & canvas</h2>
            <InspectorSectionControls section={{ ...canvasInspector, children: canvasInspector.children?.filter((section) => section.label !== 'Background') }} {...inspectorControls} />
          </section>
          <section className="inspector-section background-section">
            <h2>Background <span>{backgroundLabel(document.canvas.background)}</span></h2>
            <div className="background-swatches">
              <button
                className={`background-swatch${document.canvas.background ? '' : ' active'}`}
                type="button"
                onClick={() => setBackground(null)}
                aria-pressed={!document.canvas.background}
              >
                <span className="background-none" aria-hidden="true" />
                <span>None</span>
              </button>
              {BACKGROUND_SWATCHES.map((swatch) => (
                <button
                  key={swatch.label}
                  className={`background-swatch${isActiveBackground(document.canvas.background, swatch.hex) ? ' active' : ''}`}
                  type="button"
                  onClick={() => setBackground({ kind: 'solid', color: hexToRgba(swatch.hex) })}
                  aria-pressed={isActiveBackground(document.canvas.background, swatch.hex)}
                >
                  <span style={{ background: swatch.hex }} aria-hidden="true" />
                  <span>{swatch.label}</span>
                </button>
              ))}
            </div>
            <label>
              <span>Custom</span>
              <input
                className="jelly-field"
                type="color"
                aria-label="Custom background colour"
                value={backgroundHex(document.canvas.background)}
                onChange={(event) => setBackground({ kind: 'solid', color: hexToRgba(event.target.value) })}
              />
            </label>
            {/* Transparent export is the product's core promise, so the one thing a background
                changes beyond colour gets said out loud rather than discovered at export time. */}
            <p className="foundation-note">
              A background fills the frame, so exports stop being transparent and stop cropping to
              the artwork. Set it back to None to get both behaviours back.
            </p>
            <details className="metadata-section">
              <summary>Background paint</summary>
              <InspectorSectionControls section={canvasInspector.children!.find((section) => section.label === 'Background')!} {...inspectorControls} />
            </details>
            <p className="inspector-hint canvas-licenses">
              Works offline. <a href={`${import.meta.env.BASE_URL}licenses/index.html`} target="_blank" rel="noopener">Licenses and third-party notices</a>
            </p>
          </section>
          </div>
        </aside>
      </div>

      <section className="layers-strip" aria-label="Layers">
        <div className="layers-title">
          <span>FILM</span>
          <strong>{String(document.elements.length).padStart(2, '0')}</strong>
        </div>
        <ul className="layer-list">
          {[...document.elements].reverse().map((element) => (
            <li
              className={`layer-item ${element.id === selectedElementId ? 'selected' : ''}`}
              key={element.id}
            >
              <button
                className="layer-main"
                type="button"
                aria-current={element.id === selectedElementId ? 'true' : undefined}
                onClick={() => selectElementFromUi(element.id)}
              >
                <span className="layer-kind">{element.type === 'text' ? 'T' : 'S'}</span>
                <span>{element.name}</span>
              </button>
              <button
                className={`layer-visibility ${element.visible ? 'visible' : ''}`}
                type="button"
                aria-label={`${element.name} visible`}
                aria-pressed={element.visible}
                title={element.visible ? 'Hide layer' : 'Show layer'}
                onClick={() => {
                  updateDocument('Toggle layer visibility', (draft) => {
                    const candidate = draft.elements.find((item) => item.id === element.id);
                    if (candidate) candidate.visible = !candidate.visible;
                  });
                }}
              >
                {element.visible ? 'ON' : 'OFF'}
              </button>
            </li>
          ))}
        </ul>
        <div className="layer-actions" role="group" aria-label="Layer actions">
          <button className="orb orb-xs orb-grape" type="button" onClick={() => moveSelectedLayer(-1)} disabled={!selectedElementId} aria-label="Move layer backward">BACK</button>
          <button className="orb orb-xs orb-grape" type="button" onClick={() => moveSelectedLayer(1)} disabled={!selectedElementId} aria-label="Move layer forward">FWD</button>
          <button className="orb orb-xs orb-aqua" type="button" onClick={duplicateSelected} disabled={!selectedElementId} aria-label="Duplicate selected layer" title="Duplicate (Ctrl+D)">DUP</button>
          <button className="orb orb-xs orb-lime" type="button" onClick={addText} aria-label="Add text layer">+</button>
          <button className="orb orb-xs orb-cherry" type="button" onClick={removeSelected} disabled={!selectedElementId} aria-label="Delete selected layer">DEL</button>
        </div>
      </section>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {selectionStatus}
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>
      <div className="toast-region">
        {isExporting && (
          <div className="export-status">
            <div className="export-status-header">
              <strong>
                {activeExport.format === 'png'
                  ? 'Exporting PNG…'
                  : exportPhase === 'encoding'
                    ? `Encoding ${activeExport.format.toUpperCase()}…`
                    : `Exporting ${activeExport.format.toUpperCase()} ${Math.round(exportProgress * 100)}%`}
              </strong>
              <span>{activeExport.scale}x</span>
            </div>
            <div
              className={`export-status-bar${activeExport.format === 'png' ? ' indeterminate' : ''}`}
              role="progressbar"
              aria-label="Export progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={activeExport.format === 'png' ? undefined : Math.round(exportProgress * 100)}
            >
              <span style={activeExport.format === 'png' ? undefined : { width: `${Math.round(exportProgress * 100)}%` }} />
            </div>
            {activeExport.format !== 'png' && (
              <button className="orb orb-xs orb-cherry" type="button" onClick={cancelExport}>Cancel export</button>
            )}
          </div>
        )}
        {toasts.length > 0 && (
          <div className="toast-list" role="status" aria-live="polite">
            {toasts.map((toast) => (
              <button
                key={toast.id}
                type="button"
                className={`toast toast-${toast.tone}`}
                onClick={() => dismissToast(toast.id)}
                onMouseEnter={() => holdToast(toast.id)}
                onMouseLeave={() => resumeToast(toast.id, toast.tone)}
                onFocus={() => holdToast(toast.id)}
                onBlur={() => resumeToast(toast.id, toast.tone)}
              >
                {toast.message}
              </button>
            ))}
          </div>
        )}
      </div>
      {serviceWorkerUpdate && (
        <div className="update-banner" role="status">
          <span>An update is ready.</span>
          <button className="orb orb-sm orb-sun" type="button" disabled={isUpdating} onClick={() => void applyServiceWorkerUpdate()}>
            {isUpdating ? 'Saving...' : 'Save and reload'}
          </button>
        </div>
      )}
      {projectsOpen && (
        <ProjectsDialog
          document={document}
          onClose={() => setProjectsOpen(false)}
          onRename={renameProject}
          onNewProject={startNewProject}
          onOpenProject={openProject}
          onDuplicateProject={duplicateProject}
          onDeleteProject={deleteProject}
          onSaveFile={saveProjectFile}
          onOpenFile={openProjectFile}
        />
      )}
    </div>
  );
}

function swatchGradient(colors: readonly string[]): string {
  return `linear-gradient(145deg, ${colors.join(', ')})`;
}

/**
 * The paint block of an effect row: what the effect draws with, as opposed to what colour a
 * single-colour effect is.
 *
 * Any paint-bearing effect can switch between a solid and a gradient here, which is what makes a
 * gradient authorable at all -- before this, gradients only ever arrived via presets. The other
 * paint kinds (ramp, matcap, texture) have no authoring UI, so the switch shows them truthfully
 * and converts away from them on the first pick.
 */
function EffectPaintControls({ effect, onKindChange, onSolidChange, onStopChange, onStopOffsetChange, onAddStop, onRemoveStop, onTypeChange, onAngleChange }: {
  effect: Effect;
  onKindChange: (kind: 'solid' | 'gradient') => void;
  onSolidChange: (hex: string) => void;
  onStopChange: (stopIndex: number, hex: string) => void;
  onStopOffsetChange: (stopIndex: number, offset: number) => void;
  onAddStop: () => void;
  onRemoveStop: () => void;
  onTypeChange: (type: Gradient['type']) => void;
  onAngleChange: (angle: number) => void;
}) {
  if (!('paint' in effect)) return null;
  const paint = effect.paint;
  const name = effectLabel(effect.kind);
  return (
    <div className="effect-paint-controls">
      <span className="effect-color-controls">
        <label title={`${name} paint style`}>
          <span>Paint</span>
          <select
            className="jelly-select paint-kind-select"
            value={paint.kind}
            aria-label={`${name} paint style`}
            onChange={(event) => {
              const kind = event.target.value;
              if (kind === 'solid' || kind === 'gradient') onKindChange(kind);
            }}
          >
            <option value="solid">Solid</option>
            <option value="gradient">Gradient</option>
            {paint.kind !== 'solid' && paint.kind !== 'gradient' && (
              <option value={paint.kind}>{paint.kind.replace(/^./, (character) => character.toUpperCase())}</option>
            )}
          </select>
        </label>
        {paint.kind === 'solid' && (
          <label title={`${name} color`}>
            <span>Color</span>
            <input
              type="color"
              value={rgbaToHex(paint.color)}
              aria-label={`${name} color`}
              onInput={(event) => onSolidChange(event.currentTarget.value)}
            />
          </label>
        )}
      </span>
      {paint.kind === 'gradient' && (
        <>
          <GradientStopBar name={name} gradient={paint.gradient} onStopOffsetChange={onStopOffsetChange} />
          <span className="effect-color-controls gradient-stops">
            <span className="paint-row-name">Stops</span>
            {paint.gradient.stops.map((stop, stopIndex) => (
              <input
                key={stopIndex}
                type="color"
                value={rgbaToHex(stop.color)}
                aria-label={`${name} gradient stop ${stopIndex + 1}`}
                title={`Stop ${stopIndex + 1}`}
                onInput={(event) => onStopChange(stopIndex, event.currentTarget.value)}
              />
            ))}
            <button
              type="button"
              onClick={onRemoveStop}
              disabled={paint.gradient.stops.length <= MIN_GRADIENT_STOPS}
              aria-label={`Remove ${name.toLowerCase()} gradient stop`}
            >−</button>
            <button
              type="button"
              onClick={onAddStop}
              disabled={paint.gradient.stops.length >= MAX_GRADIENT_STOPS}
              aria-label={`Add ${name.toLowerCase()} gradient stop`}
            >+</button>
          </span>
          <span className="effect-color-controls">
            <label title="Gradient shape">
              <span>Shape</span>
              <select
                className="jelly-select paint-kind-select"
                value={paint.gradient.type}
                aria-label={`${name} gradient shape`}
                onChange={(event) => onTypeChange(event.target.value as Gradient['type'])}
              >
                <option value="linear">Linear</option>
                <option value="reflected">Mirror</option>
                <option value="radial">Radial</option>
                <option value="angular">Sweep</option>
                {/* Diamond can arrive in a shared document but currently draws as linear, so it
                    is shown when present rather than offered. */}
                {paint.gradient.type === 'diamond' && <option value="diamond">Diamond</option>}
              </select>
            </label>
          </span>
          {/* A radial gradient has no axis to turn, so no angle is advertised for it. */}
          {paint.gradient.type !== 'radial' && (
            <label className="effect-quick-control">
              <span>Angle</span>
              <input
                className="goo-range"
                type="range"
                min="0"
                max="360"
                step="1"
                value={paint.gradient.angle}
                onChange={(event) => onAngleChange(Number(event.target.value))}
              />
              <output>{Math.round(paint.gradient.angle)}</output>
            </label>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The gradient run with a draggable handle per stop.
 *
 * Colour alone cannot author a metal: the polished-bar profile is bright-dark-bright with the
 * waist placed, and *where* a stop sits is as much of the design as what colour it is. Handles
 * drag along the bar and answer arrow keys, and neighbours bound every move inclusively -- stops
 * may meet, which is the model's hard edge, but never pass each other.
 */
function GradientStopBar({ name, gradient, onStopOffsetChange }: {
  name: string;
  gradient: Gradient;
  onStopOffsetChange: (stopIndex: number, offset: number) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const run = gradient.stops
    .map((stop) => `${rgbaToCss(stop.color)} ${(stop.offset * 100).toFixed(1)}%`)
    .join(', ');
  const moveTo = (stopIndex: number, clientX: number) => {
    const bar = barRef.current;
    if (!bar) return;
    const bounds = bar.getBoundingClientRect();
    if (bounds.width === 0) return;
    onStopOffsetChange(stopIndex, (clientX - bounds.left) / bounds.width);
  };
  return (
    <div ref={barRef} className="gradient-stop-bar" style={{ background: `linear-gradient(90deg, ${run})` }}>
      {gradient.stops.map((stop, stopIndex) => (
        <button
          key={stopIndex}
          type="button"
          className="gradient-stop-handle"
          style={{ left: `${stop.offset * 100}%` }}
          role="slider"
          aria-label={`${name} gradient stop ${stopIndex + 1} position`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(stop.offset * 100)}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) moveTo(stopIndex, event.clientX);
          }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 0.05 : 0.01;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
              event.preventDefault();
              onStopOffsetChange(stopIndex, stop.offset - step);
            } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
              event.preventDefault();
              onStopOffsetChange(stopIndex, stop.offset + step);
            }
          }}
        />
      ))}
    </div>
  );
}

function rgbaToHex([red, green, blue]: readonly [number, number, number, number]): string {
  const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, '0');
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
}

/**
 * Ready-made grounds, picked so the 1990s styles have something period to sit on.
 *
 * A Memphis graphic was never printed on white -- the flat saturated ground is half of what makes
 * it read as Memphis at all -- so the swatches lead with the colours those sheets actually used.
 */
const BACKGROUND_SWATCHES = [
  { label: 'Cream', hex: '#f7f4ea' },
  { label: 'Violet', hex: '#5b5bd6' },
  { label: 'Teal', hex: '#00cfc1' },
  { label: 'Pink', hex: '#ff5fa2' },
  { label: 'Sun', hex: '#ffd93d' },
  { label: 'Ink', hex: '#141433' },
];

function hexToRgba(hex: string): Rgba {
  const rgb = hexToRgb(hex) ?? [0, 0, 0];
  return [rgb[0], rgb[1], rgb[2], 1];
}

function backgroundHex(paint: Paint | null): string {
  if (paint?.kind !== 'solid') return '#ffffff';
  return rgbaToHex(paint.color);
}

function isActiveBackground(paint: Paint | null, hex: string): boolean {
  return paint?.kind === 'solid' && backgroundHex(paint).toLowerCase() === hex.toLowerCase();
}

function backgroundLabel(paint: Paint | null): string {
  if (!paint) return 'Transparent';
  if (paint.kind === 'solid') return backgroundHex(paint).toUpperCase();
  return paint.kind.charAt(0).toUpperCase() + paint.kind.slice(1);
}

function canvasStatusLabel(canvas: WordWarpDocument['canvas']): string {
  return `${canvas.width} × ${canvas.height} · ${backgroundLabel(canvas.background)}`;
}

/**
 * A stamp's menu icon, drawn from the same generator that draws the stamp itself.
 *
 * Hand-drawn icons would be a second definition of every shape, free to drift from the first. This
 * way a menu entry cannot misrepresent what placing it produces, and a new stamp needs no icon.
 *
 * Drawn at the stamp's own proportion inside the square and centred, rather than filling it: a
 * ringed planet stretched to a square is an egg, and an icon that lies about the shape is worse
 * than no icon.
 */
function stampPreviewPath(shape: StampId): string {
  const aspect = stampAspect(shape);
  const width = aspect >= 1 ? STAMP_ICON_BOX : STAMP_ICON_BOX * aspect;
  const height = aspect >= 1 ? STAMP_ICON_BOX / aspect : STAMP_ICON_BOX;
  const offsetX = (STAMP_ICON_BOX - width) / 2;
  const offsetY = (STAMP_ICON_BOX - height) / 2;
  const place = (point: Point): string => round([point[0] + offsetX, point[1] + offsetY]);
  return stampOutline(shape, width, height).commands
    .map((command) => {
      if (command.type === 'M') return `M${place(command.point)}`;
      if (command.type === 'L') return `L${place(command.point)}`;
      if (command.type === 'Q') return `Q${place(command.control)} ${place(command.point)}`;
      if (command.type === 'C') {
        return `C${place(command.control1)} ${place(command.control2)} ${place(command.point)}`;
      }
      return 'Z';
    })
    .join(' ');
}

function round(point: Point): string {
  return `${point[0].toFixed(1)},${point[1].toFixed(1)}`;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return null;
  const value = Number.parseInt(match[1]!, 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function effectLabel(kind: TextElement['effects'][number]['kind']): string {
  return kind.replace(/([A-Z])/g, ' $1').replace(/^./, (character) => character.toUpperCase());
}

function clearShareFragment(): void {
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
}
