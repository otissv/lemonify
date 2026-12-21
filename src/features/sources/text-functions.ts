import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { PROTECTED_CHAIN } from '@/server/http/chains'
import { appFor } from '@/server/http/server-fn-context'

import type {
  PictureTextView,
  TextScriptView,
} from '@/features/sources/picture-text'

const SourceIdSchema = z.string().min(1)
const ScriptIdSchema = z.string().min(1).max(64)

/** The text read in an image, or that it is waiting or has none (AI tools decision 96). */
export const imageText = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .validator(z.object({ id: SourceIdSchema }))
  .handler(async ({ context, data }): Promise<PictureTextView> => {
    const { app, actor } = await appFor(context)
    return app.texts.text(actor, data.id)
  })

/** The script the User reads text in, and the scripts they can choose (AI tools decision 93). */
export const textScript = createServerFn({ method: 'GET' })
  .middleware(PROTECTED_CHAIN)
  .handler(async ({ context }): Promise<TextScriptView> => {
    const { app, actor } = await appFor(context)
    return app.texts.script(actor)
  })

/** Keeps the User's script and has their library read again in it (AI tools decision 93). */
export const setTextScript = createServerFn({ method: 'POST' })
  .middleware(PROTECTED_CHAIN)
  .validator(z.object({ script: ScriptIdSchema }))
  .handler(async ({ context, data }): Promise<TextScriptView> => {
    const { app, actor } = await appFor(context)
    return app.texts.setScript(actor, data.script)
  })
