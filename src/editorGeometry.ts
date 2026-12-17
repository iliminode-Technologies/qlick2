export type ResizeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export interface LayerBounds {
  x: number
  y: number
  width: number
  height: number
}

export function fitImageToCanvas(imageWidth: number, imageHeight: number, canvasWidth: number, canvasHeight: number, maxCanvasFraction = 0.72): LayerBounds {
  const scale = Math.min(canvasWidth * maxCanvasFraction / imageWidth, canvasHeight * maxCanvasFraction / imageHeight)
  const width = Math.max(1, Math.round(imageWidth * scale))
  const height = Math.max(1, Math.round(imageHeight * scale))
  return { x: Math.round((canvasWidth - width) / 2), y: Math.round((canvasHeight - height) / 2), width, height }
}

export function resizeFromCorner(start: LayerBounds, deltaX: number, deltaY: number, corner: ResizeCorner, minimumSize = 24): LayerBounds {
  const left = corner.endsWith('left')
  const top = corner.startsWith('top')
  const widthChange = (left ? -deltaX : deltaX) / start.width
  const heightChange = (top ? -deltaY : deltaY) / start.height
  const change = Math.abs(widthChange) > Math.abs(heightChange) ? widthChange : heightChange
  const scale = Math.max(minimumSize / start.width, minimumSize / start.height, 1 + change)
  const width = Math.round(start.width * scale)
  const height = Math.round(start.height * scale)
  return {
    x: Math.round(start.x + (left ? start.width - width : 0)),
    y: Math.round(start.y + (top ? start.height - height : 0)),
    width,
    height,
  }
}