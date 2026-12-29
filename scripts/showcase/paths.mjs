import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const APP = 'http://localhost:5173'
export const OUT = `${ROOT}showcase-output`
export const SESSION = `${OUT}/session.json`
