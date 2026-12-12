// @ts-check
// POST /api/north: passes one of a few fixed calls to North with the person's North API key
// (header x-north-key). See _lib/north.js.
import { relay } from './_lib/north.js';

/** @param {Request} req */
export function POST(req) {
  return relay(req);
}
