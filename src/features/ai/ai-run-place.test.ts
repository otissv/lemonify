import { describe, expect, it } from 'vitest'

import {
  AiRunPlace,
  BROWSER_AI_TOOLS,
  ToolRunChoice,
  runsInBrowser,
  storedRunChoices,
  storedRunPlace,
} from '@/features/ai/ai-run-place'
import { AiToolId } from '@/features/ai/ai-tools'

describe('where an AI tool runs (AI tools decision 7)', () => {
  it('runs on the server by default, so no model downloads until Browser is chosen', () => {
    expect(
      runsInBrowser(AiToolId.RemoveBackground, AiRunPlace.Server, {}),
    ).toBe(false)
  })

  it('follows the global switch unless the tool overrides it', () => {
    expect(
      runsInBrowser(AiToolId.RemoveBackground, AiRunPlace.Browser, {}),
    ).toBe(true)
    expect(
      runsInBrowser(AiToolId.RemoveBackground, AiRunPlace.Browser, {
        [AiToolId.RemoveBackground]: ToolRunChoice.Server,
      }),
    ).toBe(false)
    expect(
      runsInBrowser(AiToolId.RemoveBackground, AiRunPlace.Server, {
        [AiToolId.RemoveBackground]: ToolRunChoice.Browser,
      }),
    ).toBe(true)
    expect(
      runsInBrowser(AiToolId.RemoveBackground, AiRunPlace.Browser, {
        [AiToolId.RemoveBackground]: ToolRunChoice.Global,
      }),
    ).toBe(true)
  })

  it('keeps a tool the browser cannot run on the server, whatever the switches say', () => {
    expect(BROWSER_AI_TOOLS).not.toContain(AiToolId.Upscale)
    expect(
      runsInBrowser(AiToolId.Upscale, AiRunPlace.Browser, {
        [AiToolId.Upscale]: ToolRunChoice.Browser,
      }),
    ).toBe(false)
  })

  it('lets Colourise run in the browser when the switches say so (AI tools decision 63)', () => {
    expect(BROWSER_AI_TOOLS).toContain(AiToolId.Colourise)
    expect(runsInBrowser(AiToolId.Colourise, AiRunPlace.Browser, {})).toBe(true)
    expect(runsInBrowser(AiToolId.Colourise, AiRunPlace.Server, {})).toBe(false)
  })

  it('lets Deblur run in the browser when the switches say so (AI tools decision 69)', () => {
    expect(BROWSER_AI_TOOLS).toContain(AiToolId.Deblur)
    expect(runsInBrowser(AiToolId.Deblur, AiRunPlace.Browser, {})).toBe(true)
    expect(runsInBrowser(AiToolId.Deblur, AiRunPlace.Server, {})).toBe(false)
  })

  it('lets Low-light enhance run in the browser when the switches say so (AI tools decision 74)', () => {
    expect(BROWSER_AI_TOOLS).toContain(AiToolId.LowLight)
    expect(runsInBrowser(AiToolId.LowLight, AiRunPlace.Browser, {})).toBe(true)
    expect(runsInBrowser(AiToolId.LowLight, AiRunPlace.Server, {})).toBe(false)
  })

  it('keeps Person selection on the server, whatever the switches say (AI tools decision 48)', () => {
    expect(BROWSER_AI_TOOLS).not.toContain(AiToolId.PersonSelection)
    expect(
      runsInBrowser(AiToolId.PersonSelection, AiRunPlace.Browser, {
        [AiToolId.PersonSelection]: ToolRunChoice.Browser,
      }),
    ).toBe(false)
    expect(storedRunChoices({ [AiToolId.PersonSelection]: 'browser' })).toEqual(
      {},
    )
  })

  it('offers Face selection in the browser, under the switches (AI tools decision 54)', () => {
    expect(BROWSER_AI_TOOLS).toContain(AiToolId.FaceSelection)
    expect(BROWSER_AI_TOOLS).toContain(AiToolId.Saliency)
    expect(
      runsInBrowser(AiToolId.FaceSelection, AiRunPlace.Server, {
        [AiToolId.FaceSelection]: ToolRunChoice.Browser,
      }),
    ).toBe(true)
  })

  it('reads stored switches back, and anything not valid as the default', () => {
    expect(storedRunPlace('browser')).toBe(AiRunPlace.Browser)
    expect(storedRunPlace('gpu')).toBe(AiRunPlace.Server)
    expect(storedRunPlace(undefined)).toBe(AiRunPlace.Server)
    expect(
      storedRunChoices({
        [AiToolId.RemoveBackground]: 'browser',
        nope: 'server',
        [AiToolId.Upscale]: 'browser',
      }),
    ).toEqual({ [AiToolId.RemoveBackground]: ToolRunChoice.Browser })
    expect(storedRunChoices('nonsense')).toEqual({})
  })
})
