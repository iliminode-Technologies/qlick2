const imageMimeTypes: Record<string, string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

export const getImageMimeType = (file: { name: string; type: string }) => {
  const mimeType = file.type.toLowerCase().split(';')[0]
  if (Object.values(imageMimeTypes).includes(mimeType)) return mimeType
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  return imageMimeTypes[extension] ?? null
}