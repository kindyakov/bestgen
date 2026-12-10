export function isStudioOrigin(origin: string) {
  const allowed = process.env.BESTGEN_STUDIO_ORIGIN;
  return allowed ? origin === allowed : /^http:\/\/(?:127\.0\.0\.1|localhost):3030$/.test(origin);
}

export function allowsLocalRequest(origin?: string) {
  return !origin || isStudioOrigin(origin);
}
