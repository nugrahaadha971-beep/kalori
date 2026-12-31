import { useEffect, useRef } from 'react';

interface StackEntry {
  id: number;
  close: () => void;
  closedByPop: boolean;
}

const stack: StackEntry[] = [];
let nextId = 1;
let listenerAttached = false;
let ignorePopCount = 0;
let pendingBackSteps = 0;
let flushScheduled = false;

function flushHistoryBack() {
  flushScheduled = false;
  if (typeof window === 'undefined' || pendingBackSteps <= 0) {
    pendingBackSteps = 0;
    return;
  }
  const steps = pendingBackSteps;
  pendingBackSteps = 0;
  ignorePopCount += 1;
  window.history.go(-steps);
}

function scheduleBack(steps: number) {
  if (typeof window === 'undefined' || steps <= 0) return;
  pendingBackSteps += steps;
  if (!flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushHistoryBack);
  }
}

function handlePopState() {
  if (ignorePopCount > 0) {
    ignorePopCount -= 1;
    return;
  }
  const top = stack.pop();
  if (!top) return;
  top.closedByPop = true;
  top.close();
}

function ensureListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handlePopState);
  listenerAttached = true;
}

/**
 * Registers an open panel/dialog on the browser history stack so pressing
 * the Android Back button closes only the topmost overlay one layer at a time.
 */
export function useBackClose(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    ensureListener();

    const entry: StackEntry = {
      id: nextId++,
      close: () => onCloseRef.current(),
      closedByPop: false,
    };

    stack.push(entry);
    window.history.pushState({ ...(window.history.state ?? {}), pkOverlayId: entry.id }, '');

    return () => {
      if (entry.closedByPop) return;
      const idx = stack.indexOf(entry);
      if (idx === -1) return;
      stack.splice(idx, 1);
      // Only step browser history back if the entry being removed was on top,
      // or count consecutively popped entries via microtask batching.
      if (idx === stack.length) {
        scheduleBack(1);
      }
    };
  }, [isOpen]);
}
