export const WIDGET_SIZE = 56;
export const VIEWPORT_MARGIN = 16;
export const DEFAULT_EDGE_OFFSET = 24;
export const DRAG_THRESHOLD_PX = 6;
export const POPOVER_GAP = 12;

export interface Point2D {
  x: number;
  y: number;
}

export interface PopoverPlacement {
  left: number;
  top: number;
  transformOrigin: string;
  horizontal: "left" | "right";
  vertical: "above" | "below";
}

export function getDefaultWidgetPosition(
  viewportW: number,
  viewportH: number,
  size = WIDGET_SIZE
): Point2D {
  return clampWidgetPosition(
    viewportW - size - DEFAULT_EDGE_OFFSET,
    viewportH - size - DEFAULT_EDGE_OFFSET,
    viewportW,
    viewportH,
    size
  );
}

/**
 * Clamps floating widget coordinates strictly inside viewport bounds so the
 * launcher can be dragged to top-left or any corner without going off-screen.
 */
export function clampWidgetPosition(
  x: number,
  y: number,
  viewportW: number,
  viewportH: number,
  size = WIDGET_SIZE,
  margin = VIEWPORT_MARGIN
): Point2D {
  const maxX = Math.max(margin, viewportW - size - margin);
  const maxY = Math.max(margin, viewportH - size - margin);
  return {
    x: Math.round(Math.min(Math.max(x, margin), maxX)),
    y: Math.round(Math.min(Math.max(y, margin), maxY)),
  };
}

/**
 * Returns true when pointer movement exceeds the tap/click drag threshold.
 */
export function isDragGesture(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  thresholdPx = DRAG_THRESHOLD_PX
): boolean {
  return Math.hypot(endX - startX, endY - startY) > thresholdPx;
}

/**
 * Computes an in-viewport popover position anchored to the circular launcher's
 * current quadrant so dragging the robot to top-left opens the chatbot cleanly
 * below and to the right, while bottom-right opens above and to the left.
 */
export function computePopoverPlacement(params: {
  buttonX: number;
  buttonY: number;
  viewportW: number;
  viewportH: number;
  panelW: number;
  panelH: number;
  buttonSize?: number;
  margin?: number;
  gap?: number;
}): PopoverPlacement {
  const {
    buttonX,
    buttonY,
    viewportW,
    viewportH,
    panelW,
    panelH,
    buttonSize = WIDGET_SIZE,
    margin = VIEWPORT_MARGIN,
    gap = POPOVER_GAP,
  } = params;

  const btnCenterX = buttonX + buttonSize / 2;
  const btnCenterY = buttonY + buttonSize / 2;

  const onRightHalf = btnCenterX > viewportW / 2;
  const onBottomHalf = btnCenterY > viewportH / 2;

  // Align panel edge with the robot button and open inward
  const rawLeft = onRightHalf
    ? buttonX + buttonSize - panelW
    : buttonX;
  const rawTop = onBottomHalf
    ? buttonY - panelH - gap
    : buttonY + buttonSize + gap;

  const maxLeft = Math.max(margin, viewportW - panelW - margin);
  const maxTop = Math.max(margin, viewportH - panelH - margin);

  const left = Math.round(Math.min(Math.max(rawLeft, margin), maxLeft));
  const top = Math.round(Math.min(Math.max(rawTop, margin), maxTop));

  const vertical: "above" | "below" = onBottomHalf ? "above" : "below";
  const horizontal: "left" | "right" = onRightHalf ? "left" : "right";
  const originY = onBottomHalf ? "bottom" : "top";
  const originX = onRightHalf ? "right" : "left";

  return {
    left,
    top,
    transformOrigin: `${originY} ${originX}`,
    horizontal,
    vertical,
  };
}
