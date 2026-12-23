import { z } from 'zod'

/** Any value JSON can hold. One schema for all, so the API's document describes it once. */
export const JsonValueSchema = z.json()
