import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { AiProgressRow } from '@/features/ai/ai-progress-row'
import { AreaBrush } from '@/features/ai/area-brush'
import {
  GenerativeFillPromptSchema,
  MAX_PROMPT_LENGTH,
  SeedSchema,
} from '@/features/ai/generative-fill'
import {
  GENERATIVE_FILL_PHASE_LABELS,
  useGenerativeFill,
} from '@/features/ai/use-generative-fill'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { ToolHint } from '@/features/painting/stroke-tool-options'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { useGenerativeFillStore } from '@/store/generative-fill-store'

const HINT =
  'Paint where to fill, describe what to paint there, then Generate. The fill is added as a new layer above this one. A fill takes about a minute on a free graphics card, or about 8 minutes on the CPU when the card is shared, and other AI tools wait for it.'

/** A typed seed: none when empty, so a new one is picked; a reason when it is not a seed. */
type TypedSeed = { seed: number | undefined } | { problem: string }

function typedSeed(text: string): TypedSeed {
  if (text.trim() === '') return { seed: undefined }
  const parsed = SeedSchema.safeParse(Number(text))
  if (parsed.success) return { seed: parsed.data }
  return { problem: parsed.error.issues[0]?.message ?? 'That is not a seed.' }
}

function PromptField({
  documentId,
}: {
  documentId: string
}): React.JSX.Element {
  const id = useId()
  const prompt = useGenerativeFillStore(
    (state) => state.documents[documentId]?.prompt ?? '',
  )
  const setPrompt = useGenerativeFillStore((state) => state.setPrompt)
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>): void =>
      setPrompt(documentId, event.target.value),
    [setPrompt, documentId],
  )
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Prompt</Label>
      <Textarea
        id={id}
        value={prompt}
        maxLength={MAX_PROMPT_LENGTH}
        placeholder="What to paint into the area, such as a wooden bench"
        onChange={handleChange}
      />
    </div>
  )
}

function SeedField({
  value,
  problem,
  onChange,
}: {
  value: string
  problem: string | undefined
  onChange: (text: string) => void
}): React.JSX.Element {
  const id = useId()
  const problemId = useId()
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void =>
      onChange(event.target.value),
    [onChange],
  )
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Seed</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        placeholder="New each time"
        aria-invalid={problem !== undefined}
        aria-describedby={problem === undefined ? undefined : problemId}
        onChange={handleChange}
      />
      {problem !== undefined && (
        <p id={problemId} className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </div>
  )
}

function FillActions({
  documentId,
  layerId,
}: {
  documentId: string
  layerId: string
}): React.JSX.Element {
  const runner = useGenerativeFill(documentId, layerId)
  const { area, lastFill, progress, problem, cancel } = runner
  const prompt = useGenerativeFillStore(
    (state) => state.documents[documentId]?.prompt ?? '',
  )
  const [seedText, setSeedText] = useState('')
  const seed = typedSeed(seedText)
  const asked = GenerativeFillPromptSchema.safeParse(prompt)
  const ready = area !== undefined && asked.success && 'seed' in seed
  const handleGenerate = useCallback(async (): Promise<void> => {
    if (!asked.success || !('seed' in seed)) return
    await runner.generate(asked.data, seed.seed)
  }, [asked, seed, runner])
  const handleTryAgain = useCallback(async (): Promise<void> => {
    await runner.tryAgain()
  }, [runner])
  return (
    <>
      <SeedField
        value={seedText}
        problem={'problem' in seed ? seed.problem : undefined}
        onChange={setSeedText}
      />
      {progress === undefined ? (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!ready}
            onClick={handleGenerate}
          >
            Generate
          </Button>
          {lastFill !== undefined && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleTryAgain}
            >
              Try again
            </Button>
          )}
        </div>
      ) : (
        <AiProgressRow
          label={GENERATIVE_FILL_PHASE_LABELS[progress.phase]}
          fraction={progress.fraction}
          onCancel={cancel}
        />
      )}
      {lastFill !== undefined && (
        <p className="text-caption text-muted-foreground">
          Seed {lastFill.seed}
        </p>
      )}
      {problem !== '' && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
    </>
  )
}

/**
 * Generative fill's settings in the Tool options tab (AI tools decision
 * 104): the area brush it shares with Object removal, the prompt, the seed,
 * and Generate, which paints what the prompt describes into the area as a new
 * layer above the selected pixel layer on the server (decision 105), and Try
 * again, which fills the last area again with a new seed, as `document step
 * generative-fill` does.
 */
export function GenerativeFillOptions({
  documentId,
  target,
}: LayerToolOptionsProps): React.JSX.Element {
  const layer =
    target?.kind === 'layer' && isPixelLayer(target.step)
      ? target.step
      : undefined
  return (
    <div className="flex flex-col gap-4">
      <ToolHint>{HINT}</ToolHint>
      <AreaBrush documentId={documentId} />
      <PromptField documentId={documentId} />
      {layer !== undefined && (
        <FillActions
          key={layer.id}
          documentId={documentId}
          layerId={layer.id}
        />
      )}
    </div>
  )
}
