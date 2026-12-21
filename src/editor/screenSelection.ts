export interface ScreenRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface ScreenBounds extends ScreenRect {}

export function screenRectFromPoints(a: [number, number], b: [number, number]): ScreenRect {
  return {
    left: Math.min(a[0], b[0]),
    top: Math.min(a[1], b[1]),
    right: Math.max(a[0], b[0]),
    bottom: Math.max(a[1], b[1]),
  }
}

/** Left-to-right is a window selection. Right-to-left is a crossing selection. */
export function screenBoundsSelected(bounds: ScreenBounds, rect: ScreenRect, crossing: boolean): boolean {
  if (crossing) {
    return bounds.right >= rect.left && bounds.left <= rect.right &&
      bounds.bottom >= rect.top && bounds.top <= rect.bottom
  }
  return bounds.left >= rect.left && bounds.right <= rect.right &&
    bounds.top >= rect.top && bounds.bottom <= rect.bottom
}
